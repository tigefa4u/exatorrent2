package s3

import (
	"container/list"
	"context"
	"errors"
	"fmt"
	"io"
	"sync"
	"time"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

const (
	readChunkBytes = 512 << 10
)

// PieceStorage is the Spill-inspired remote piece backend. It stores verified
// pieces as individual S3 objects and keeps only an assembly buffer and a
// bounded read cache in memory.
type PieceStorage struct {
	backend *Backend
	catalog Catalog
	cfg     Config

	budget *memoryBudget
	cache  *chunkCache
	getSem chan struct{}
	putSem chan struct{}

	mu       sync.Mutex
	torrents map[string]*remoteTorrent
	closed   bool
}

func NewPieceStorage(backend *Backend, catalog Catalog) (*PieceStorage, error) {
	if backend == nil || !backend.Enabled() {
		return nil, errors.New("s3: piece storage requires an enabled backend")
	}
	if catalog == nil {
		return nil, errors.New("s3: piece storage requires a catalog")
	}
	cfg := backend.Config()
	ps := &PieceStorage{
		backend:  backend,
		catalog:  catalog,
		cfg:      cfg,
		budget:   newMemoryBudget(cfg.AssemblyBytes),
		cache:    newChunkCache(cfg.ReadCacheBytes),
		getSem:   make(chan struct{}, cfg.GetWorkers),
		putSem:   make(chan struct{}, cfg.PutWorkers),
		torrents: make(map[string]*remoteTorrent),
	}
	return ps, nil
}

func (ps *PieceStorage) Close() error {
	ps.mu.Lock()
	ps.closed = true
	torrents := make([]*remoteTorrent, 0, len(ps.torrents))
	for _, t := range ps.torrents {
		torrents = append(torrents, t)
	}
	ps.torrents = nil
	ps.mu.Unlock()
	for _, t := range torrents {
		_ = t.Close()
	}
	return nil
}

func (ps *PieceStorage) OpenTorrent(ctx context.Context, info *metainfo.Info, infoHash metainfo.Hash) (storage.TorrentImpl, error) {
	if info == nil {
		return storage.TorrentImpl{}, errors.New("s3: nil torrent info")
	}
	maxPiece := info.PieceLength
	if total := info.TotalLength(); maxPiece > total {
		maxPiece = total
	}
	if maxPiece > 0 && ps.budget.limit < 2*maxPiece {
		return storage.TorrentImpl{}, fmt.Errorf("s3: assembly_bytes (%d) must be at least twice the largest piece (%d)", ps.budget.limit, maxPiece)
	}

	ih := infoHash.HexString()
	ps.mu.Lock()
	if ps.closed {
		ps.mu.Unlock()
		return storage.TorrentImpl{}, errors.New("s3: piece storage is closed")
	}
	if existing := ps.torrents[ih]; existing != nil {
		ps.mu.Unlock()
		return existing.torrentImpl(), nil
	}
	ps.mu.Unlock()

	records, err := ps.catalog.ListPieces(ih)
	if err != nil {
		return storage.TorrentImpl{}, fmt.Errorf("s3: load catalog for %s: %w", ih, err)
	}
	t := &remoteTorrent{
		storage:  ps,
		infohash: ih,
		states:   make(map[int]*pieceState),
		readSem:  make(chan struct{}, ps.cfg.ReadWindow),
	}
	for i := range records {
		rec := records[i]
		if rec.Index < 0 || rec.Index >= info.NumPieces() {
			continue
		}
		t.states[rec.Index] = &pieceState{rec: &rec}
	}

	ps.mu.Lock()
	if ps.closed {
		ps.mu.Unlock()
		return storage.TorrentImpl{}, errors.New("s3: piece storage is closed")
	}
	ps.torrents[ih] = t
	ps.mu.Unlock()
	return t.torrentImpl(), nil
}

type remoteTorrent struct {
	storage  *PieceStorage
	infohash string
	readSem  chan struct{}

	mu     sync.Mutex
	states map[int]*pieceState
	closed bool
}

type pieceState struct {
	mu     sync.Mutex
	buf    []byte
	budget int64
	rec    *PieceRecord
	closed bool
}

func (t *remoteTorrent) torrentImpl() storage.TorrentImpl {
	return storage.TorrentImpl{
		Piece: func(p metainfo.Piece) storage.PieceImpl {
			return &remotePiece{
				torrent: t,
				index:   p.Index(),
				length:  p.Length(),
			}
		},
		Close: func() error {
			return t.Close()
		},
		CloseWriters: func() error { return nil },
	}
}

func (t *remoteTorrent) state(index int) *pieceState {
	t.mu.Lock()
	defer t.mu.Unlock()
	s := t.states[index]
	if s == nil {
		s = &pieceState{}
		t.states[index] = s
	}
	return s
}

func (t *remoteTorrent) Close() error {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil
	}
	t.closed = true
	states := make([]*pieceState, 0, len(t.states))
	for _, s := range t.states {
		states = append(states, s)
	}
	t.mu.Unlock()

	for _, s := range states {
		s.mu.Lock()
		s.closed = true
		t.storage.budget.releaseLocked(s, &s.buf)
		s.mu.Unlock()
	}
	t.storage.mu.Lock()
	if t.storage.torrents != nil && t.storage.torrents[t.infohash] == t {
		delete(t.storage.torrents, t.infohash)
	}
	t.storage.mu.Unlock()
	return nil
}

type remotePiece struct {
	torrent *remoteTorrent
	index   int
	length  int64
}

func (p *remotePiece) ReadAt(dst []byte, off int64) (int, error) {
	if len(dst) == 0 {
		return 0, nil
	}
	if off < 0 {
		return 0, errors.New("s3: negative piece offset")
	}
	if off >= p.length {
		return 0, io.EOF
	}
	n := len(dst)
	if int64(n) > p.length-off {
		n = int(p.length - off)
	}
	state := p.torrent.state(p.index)

	state.mu.Lock()
	if state.buf != nil {
		copy(dst[:n], state.buf[off:off+int64(n)])
		state.mu.Unlock()
		if n < len(dst) {
			return n, io.EOF
		}
		return n, nil
	}
	if state.rec == nil {
		state.mu.Unlock()
		return 0, io.EOF
	}
	rec := *state.rec
	state.mu.Unlock()

	read := 0
	for read < n {
		pieceOff := off + int64(read)
		chunkIndex := int(pieceOff / readChunkBytes)
		chunkStart := int64(chunkIndex) * readChunkBytes
		chunkLen := int64(readChunkBytes)
		if chunkStart+chunkLen > p.length {
			chunkLen = p.length - chunkStart
		}
		data, err := p.torrent.fetchChunk(rec, chunkIndex, chunkStart, chunkLen)
		if err != nil {
			if read > 0 {
				return read, err
			}
			return 0, err
		}
		inChunk := int(pieceOff - chunkStart)
		if inChunk < 0 || inChunk >= len(data) {
			return read, fmt.Errorf("s3: invalid chunk offset %d", inChunk)
		}
		copied := copy(dst[read:n], data[inChunk:])
		read += copied
		if copied == 0 {
			return read, io.ErrUnexpectedEOF
		}
	}
	if n < len(dst) {
		return n, io.EOF
	}
	return n, nil
}

func (t *remoteTorrent) fetchChunk(rec PieceRecord, chunkIndex int, start, length int64) ([]byte, error) {
	key := chunkKey{infohash: t.infohash, piece: rec.Index, chunk: chunkIndex}
	data, err := t.storage.cache.get(context.Background(), key, func(ctx context.Context) ([]byte, error) {
		if err := acquire(ctx, t.readSem); err != nil {
			return nil, err
		}
		defer release(t.readSem)
		if err := acquire(ctx, t.storage.getSem); err != nil {
			return nil, err
		}
		defer release(t.storage.getSem)
		opCtx, cancel := context.WithTimeout(ctx, defaultOperationTimeout)
		defer cancel()
		return t.storage.backend.GetPieceRange(opCtx, rec, start, length)
	})
	if err != nil {
		return nil, err
	}
	if int64(len(data)) != length {
		return nil, fmt.Errorf("s3: cached chunk has %d bytes, expected %d", len(data), length)
	}
	return data, nil
}

func (p *remotePiece) WriteAt(data []byte, off int64) (int, error) {
	if len(data) == 0 {
		return 0, nil
	}
	if off < 0 || off+int64(len(data)) > p.length {
		return 0, fmt.Errorf("s3: write [%d,%d) outside piece of length %d", off, off+int64(len(data)), p.length)
	}
	state := p.torrent.state(p.index)
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.closed {
		return 0, errors.New("s3: torrent storage is closed")
	}
	if state.rec != nil {
		return 0, errors.New("s3: cannot write to a complete piece")
	}
	if state.buf == nil {
		want := 2 * p.length
		state.budget = want
		p.torrent.storage.budget.acquire(want)
		state.buf = make([]byte, p.length)
	}
	copy(state.buf[off:off+int64(len(data))], data)
	return len(data), nil
}

func (p *remotePiece) MarkComplete() error {
	state := p.torrent.state(p.index)
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.closed {
		return errors.New("s3: torrent storage is closed")
	}
	if state.rec != nil {
		return nil
	}
	if state.buf == nil {
		return errors.New("s3: cannot complete a piece without assembled data")
	}

	if err := acquire(context.Background(), p.torrent.storage.putSem); err != nil {
		return err
	}
	defer release(p.torrent.storage.putSem)
	opCtx, cancel := context.WithTimeout(context.Background(), defaultOperationTimeout)
	defer cancel()
	rec, err := p.torrent.storage.backend.PutPiece(opCtx, p.torrent.infohash, p.index, state.buf, p.torrent.storage.cfg.Guard)
	if err != nil {
		return err
	}
	if err := p.torrent.storage.catalog.PutPiece(rec); err != nil {
		// The upload is not usable without a catalog guard. Best-effort remove
		// it so a retry does not leave an untracked object.
		delCtx, delCancel := context.WithTimeout(context.Background(), 30*time.Second)
		_ = p.torrent.storage.backend.DeletePiece(delCtx, rec)
		delCancel()
		return fmt.Errorf("s3: save catalog for %s piece %d: %w", p.torrent.infohash, p.index, err)
	}
	state.rec = &rec
	p.torrent.storage.budget.releaseLocked(state, &state.buf)
	return nil
}

func (p *remotePiece) MarkNotComplete() error {
	state := p.torrent.state(p.index)
	state.mu.Lock()
	defer state.mu.Unlock()
	if state.closed {
		return nil
	}
	var rec *PieceRecord
	if state.rec != nil {
		if err := p.torrent.storage.catalog.DeletePiece(p.torrent.infohash, p.index); err != nil {
			return fmt.Errorf("s3: clear catalog for %s piece %d: %w", p.torrent.infohash, p.index, err)
		}
		rec = state.rec
		state.rec = nil
	}
	if rec != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		_ = p.torrent.storage.backend.DeletePiece(ctx, *rec)
		cancel()
	}
	p.torrent.storage.cache.invalidatePiece(p.torrent.infohash, p.index)
	p.torrent.storage.budget.releaseLocked(state, &state.buf)
	return nil
}

func (p *remotePiece) Completion() storage.Completion {
	state := p.torrent.state(p.index)
	state.mu.Lock()
	defer state.mu.Unlock()
	return storage.Completion{Ok: true, Complete: state.rec != nil}
}

// memoryBudget accounts assembly buffers conservatively: twice the logical
// piece size, matching Spill's headroom for in-flight copies.
type memoryBudget struct {
	mu    sync.Mutex
	cond  *sync.Cond
	limit int64
	used  int64
}

func newMemoryBudget(limit int64) *memoryBudget {
	b := &memoryBudget{limit: limit}
	b.cond = sync.NewCond(&b.mu)
	return b
}

func (b *memoryBudget) acquire(n int64) {
	if n <= 0 {
		return
	}
	b.mu.Lock()
	for b.used+n > b.limit {
		b.cond.Wait()
	}
	b.used += n
	b.mu.Unlock()
}

func (b *memoryBudget) releaseLocked(state *pieceState, buf *[]byte) {
	if state.budget > 0 {
		b.mu.Lock()
		b.used -= state.budget
		if b.used < 0 {
			b.used = 0
		}
		b.cond.Broadcast()
		b.mu.Unlock()
		state.budget = 0
	}
	*buf = nil
}

func acquire(ctx context.Context, sem chan struct{}) error {
	select {
	case sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func release(sem chan struct{}) {
	<-sem
}

type chunkKey struct {
	infohash string
	piece    int
	chunk    int
}

type chunkEntry struct {
	key  chunkKey
	data []byte
}

type chunkCall struct {
	done chan struct{}
	data []byte
	err  error
}

type chunkCache struct {
	mu       sync.Mutex
	limit    int64
	used     int64
	lru      *list.List
	entries  map[chunkKey]*list.Element
	inflight map[chunkKey]*chunkCall
}

func newChunkCache(limit int64) *chunkCache {
	return &chunkCache{
		limit:    limit,
		lru:      list.New(),
		entries:  make(map[chunkKey]*list.Element),
		inflight: make(map[chunkKey]*chunkCall),
	}
}

func (c *chunkCache) get(ctx context.Context, key chunkKey, fetch func(context.Context) ([]byte, error)) ([]byte, error) {
	if c.limit <= 0 {
		return fetch(ctx)
	}
	c.mu.Lock()
	if elem, ok := c.entries[key]; ok {
		c.lru.MoveToFront(elem)
		data := elem.Value.(*chunkEntry).data
		c.mu.Unlock()
		return data, nil
	}
	if call, ok := c.inflight[key]; ok {
		c.mu.Unlock()
		select {
		case <-call.done:
			return call.data, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &chunkCall{done: make(chan struct{})}
	c.inflight[key] = call
	c.mu.Unlock()

	data, err := fetch(ctx)

	c.mu.Lock()
	call.data, call.err = data, err
	delete(c.inflight, key)
	if err == nil && int64(len(data)) <= c.limit {
		entry := &chunkEntry{key: key, data: data}
		elem := c.lru.PushFront(entry)
		c.entries[key] = elem
		c.used += int64(len(data))
		for c.used > c.limit {
			oldest := c.lru.Back()
			if oldest == nil {
				break
			}
			oldEntry := c.lru.Remove(oldest).(*chunkEntry)
			delete(c.entries, oldEntry.key)
			c.used -= int64(len(oldEntry.data))
		}
	}
	close(call.done)
	c.mu.Unlock()
	return data, err
}

func (c *chunkCache) invalidatePiece(infohash string, piece int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key, elem := range c.entries {
		if key.infohash == infohash && key.piece == piece {
			delete(c.entries, key)
			c.used -= int64(len(elem.Value.(*chunkEntry).data))
			c.lru.Remove(elem)
		}
	}
	if c.used < 0 {
		c.used = 0
	}
}

func (ps *PieceStorage) ForgetTorrent(infohash string) {
	ps.cache.invalidateInfohash(infohash)
}

func (c *chunkCache) invalidateInfohash(infohash string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for key, elem := range c.entries {
		if key.infohash == infohash {
			delete(c.entries, key)
			c.used -= int64(len(elem.Value.(*chunkEntry).data))
			c.lru.Remove(elem)
		}
	}
	if c.used < 0 {
		c.used = 0
	}
}

// Router routes each torrent to local or remote piece storage. Remote mode is
// selected before the torrent is opened, based on persistent catalog state.
type Router struct {
	Local    storage.ClientImplCloser
	Remote   *PieceStorage
	IsRemote func(metainfo.Hash) bool
}

func (r *Router) OpenTorrent(ctx context.Context, info *metainfo.Info, infoHash metainfo.Hash) (storage.TorrentImpl, error) {
	if r.IsRemote != nil && r.IsRemote(infoHash) {
		if r.Remote == nil {
			return storage.TorrentImpl{}, errors.New("s3: torrent is marked remote but S3 storage is not configured")
		}
		return r.Remote.OpenTorrent(ctx, info, infoHash)
	}
	if r.Local == nil {
		return storage.TorrentImpl{}, errors.New("local storage is not configured")
	}
	return r.Local.OpenTorrent(ctx, info, infoHash)
}

func (r *Router) Close() error {
	var err error
	if r.Local != nil {
		err = errors.Join(err, r.Local.Close())
	}
	if r.Remote != nil {
		err = errors.Join(err, r.Remote.Close())
	}
	return err
}

var _ storage.ClientImplCloser = (*Router)(nil)
