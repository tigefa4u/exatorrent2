package core

import (
	"sync"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
)

type completionWatch struct {
	cancel chan struct{}
	once   sync.Once
}

func (w *completionWatch) Cancel() {
	w.once.Do(func() {
		close(w.cancel)
	})
}

func registerCompletionWatch(infohash metainfo.Hash, trnt *torrent.Torrent, user string, notify bool) {
	if trnt == nil {
		return
	}

	Engine.onCloseMu.Lock()
	if Engine.onCloseMap == nil {
		Engine.onCloseMap = make(map[metainfo.Hash]*completionWatch)
	}
	if _, ok := Engine.onCloseMap[infohash]; ok {
		Engine.onCloseMu.Unlock()
		return
	}
	watch := &completionWatch{cancel: make(chan struct{})}
	Engine.onCloseMap[infohash] = watch
	Engine.onCloseMu.Unlock()

	Info.Println("Listening for Completion of Torrent ", infohash)
	go func() {
		select {
		case <-trnt.Complete().On():
		case <-watch.cancel:
			unregisterCompletionWatch(infohash, watch)
			return
		}
		unregisterCompletionWatch(infohash, watch)

		_, err := Engine.TorDb.GetTorrent(infohash)
		if err != nil {
			Info.Println(infohash, " Removed")
			return
		}

		Info.Println(infohash, " Completed")
		if notify && Engine.Econfig.GetNOC() {
			MainHub.SendMsgU(user, "resp", infohash.HexString(), "success", "Torrent Completed")
		}
		hpu := Engine.Econfig.GetHPU()
		if hpu != "" {
			trntname := trnt.Name()
			sendPostReq(infohash, hpu, trntname)
		}
	}()
}

func unregisterCompletionWatch(infohash metainfo.Hash, watch *completionWatch) {
	Engine.onCloseMu.Lock()
	if current, ok := Engine.onCloseMap[infohash]; ok && current == watch {
		delete(Engine.onCloseMap, infohash)
	}
	Engine.onCloseMu.Unlock()
}

func cancelCompletionWatch(infohash metainfo.Hash) {
	Engine.onCloseMu.Lock()
	watch, ok := Engine.onCloseMap[infohash]
	if ok {
		delete(Engine.onCloseMap, infohash)
	}
	Engine.onCloseMu.Unlock()
	if ok {
		watch.Cancel()
	}
}

func cancelAllCompletionWatches() {
	Engine.onCloseMu.Lock()
	watches := make([]*completionWatch, 0, len(Engine.onCloseMap))
	for infohash, watch := range Engine.onCloseMap {
		watches = append(watches, watch)
		delete(Engine.onCloseMap, infohash)
	}
	Engine.onCloseMu.Unlock()
	for _, watch := range watches {
		watch.Cancel()
	}
}
