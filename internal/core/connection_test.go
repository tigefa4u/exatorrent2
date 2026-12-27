package core

import (
	"sync"
	"testing"
	"time"
)

func TestHubConcurrentAccess(t *testing.T) {
	h := &Hub{Conns: make(map[string]*UserConn)}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 200; j++ {
				uc := &UserConn{Username: "user", Time: time.Now()}
				h.Add(uc)
				h.SendMsg("user", "resp", "success", "ok")
				h.SendMsgU("user", "resp", "success", "infohash", "ok")
				_ = h.ListUsers()
				h.RemoveUser("user")
				h.Remove(uc)
			}
		}()
	}
	wg.Wait()
}
