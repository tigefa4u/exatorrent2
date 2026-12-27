package core

import (
	"bufio"
	"io"
	"net/http"
	"strings"
	"time"
)

// UpdateTrackers Updates the Trackers from TrackerURL
func UpdateTrackers() {
	defer func() {
		if err := recover(); err != nil {
			Warn.Println(err)
		}
	}()
	for {
		updatetrackers()
		// Pause UpdateTrackers() every Engine.Econfig.TrackerRefresh Minutes
		time.Sleep(time.Minute * time.Duration(Engine.Econfig.GetTR()))
	}

}

// TorrentRoutine Stops Torrent on Reaching Global SeedRatio
func TorrentRoutine() {
	defer func() {
		if err := recover(); err != nil {
			Warn.Println(err)
		}
	}()
	for {
		time.Sleep(time.Minute * time.Duration(Engine.Econfig.GetSRR()))
		stoponseedratio(Engine.Econfig.GetGSR())
	}
}

func updatetrackers() {
	for _, url := range Engine.Econfig.GetTLU() {
		resp, err := httpClient.Get(url)
		if err != nil {
			Warn.Println("TrackerList URL: ", url, " is Invalid")
			continue
		}
		if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
			Warn.Println("TrackerList URL: ", url, " returned status ", resp.Status)
			_ = resp.Body.Close()
			continue
		}

		// Add Trackers to txtlines string slice
		scanner := bufio.NewScanner(io.LimitReader(resp.Body, 20<<20))
		scanner.Split(bufio.ScanLines)

		var trackerpertrurl int
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" {
				continue
			}
			if err := Engine.TrackerDB.Add(line); err != nil {
				Warn.Println("Error adding tracker", line, err)
				continue
			}
			trackerpertrurl++
		}
		if serr := scanner.Err(); serr != nil {
			Warn.Println("Error reading tracker list from ", url, ": ", serr)
		}

		_ = resp.Body.Close()
		Info.Println("Loaded ", trackerpertrurl, " trackers from ", url)
	}

	trackercount, cerr := Engine.TrackerDB.Count()
	if cerr != nil {
		Warn.Println("Error counting trackers:", cerr)
	}
	Info.Println("Loaded ", trackercount, " trackers in total , eliminating duplicates")

	// Add Trackers to Every Torrents
	trackers, terr := Engine.TrackerDB.Get()
	if terr != nil {
		Warn.Println("Error reading trackers:", terr)
	}
	trckrs := [][]string{trackers}
	en := Engine.Torc
	if en != nil {
		for _, trnt := range en.Torrents() {
			if trnt != nil {
				trnt.AddTrackers(trckrs)
			}
		}
		Info.Println("Added Loaded Trackers to Torrents")
	}
}

func stoponseedratio(sr float64) {
	if sr != 0 {
		if Engine.Torc != nil {
			trnts := Engine.Torc.Torrents()

			for _, trnt := range trnts {
				if trnt == nil {
					continue
				}
				if trnt.Info() == nil {
					continue
				}

				stats := trnt.Stats()
				seedratio, ok := calculateSeedRatio(stats.BytesWrittenData.Int64(), stats.BytesReadData.Int64())
				if !ok {
					continue
				}

				// stops task on reaching ratio
				if seedratio >= sr {
					Warn.Printf("Torrent %s Stopped on Reaching Global SeedRatio", trnt.InfoHash())
					go StopTorrent("", trnt.InfoHash())
				}
			}
		}
	}
}

func calculateSeedRatio(written, read int64) (float64, bool) {
	if read <= 0 {
		return 0, false
	}
	return float64(written) / float64(read), true
}
