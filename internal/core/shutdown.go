package core

import "sync"

var shutdownOnce sync.Once

// Shutdown closes the torrent client, storage, and all databases.
func Shutdown() {
	shutdownOnce.Do(func() {
		Warn.Println("Closing exatorrent")
		transcodeCancel()
		if Engine.Torc != nil {
			Engine.Torc.Close()
		}
		if Engine.Storage != nil {
			if err := Engine.Storage.Close(); err != nil {
				Warn.Println("Error Closing Default Storage ", err)
			}
		}
		if Engine.PcDb != nil {
			if err := Engine.PcDb.Close(); err != nil {
				Warn.Println("Error Closing PieceCompletion DB ", err)
			}
		}
		if Engine.FsDb != nil {
			Engine.FsDb.Close()
		}
		if Engine.LsDb != nil {
			Engine.LsDb.Close()
		}
		if Engine.UDb != nil {
			Engine.UDb.Close()
		}
		if Engine.TorDb != nil {
			Engine.TorDb.Close()
		}
		if Engine.TrackerDB != nil {
			Engine.TrackerDB.Close()
		}
		if Engine.TUDb != nil {
			Engine.TUDb.Close()
		}
		if Engine.S3.DB != nil {
			Engine.S3.DB.Close()
		}
	})
}
