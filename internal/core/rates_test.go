package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestFetchIDRRatesCachesAndSortsResponse(t *testing.T) {
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[
			{"date":"2026-12-29","base":"IDR","quote":"SGD","rate":0.000083},
			{"date":"2026-12-29","base":"IDR","quote":"USD","rate":0.0000625},
			{"date":"2026-12-29","base":"IDR","quote":"EUR","rate":0.000058}
		]`))
	}))
	defer server.Close()

	originalURL := frankfurterRatesURL
	originalClient := frankfurterClient
	frankfurterRatesURL = server.URL
	frankfurterClient = server.Client()
	idrRatesMu.Lock()
	idrRatesCache = nil
	idrRatesFetchedAt = time.Time{}
	idrRatesMu.Unlock()
	defer func() {
		frankfurterRatesURL = originalURL
		frankfurterClient = originalClient
		idrRatesMu.Lock()
		idrRatesCache = nil
		idrRatesFetchedAt = time.Time{}
		idrRatesMu.Unlock()
	}()

	first, err := fetchIDRRates(context.Background())
	if err != nil {
		t.Fatalf("first fetch failed: %v", err)
	}
	if len(first) != 3 {
		t.Fatalf("got %d rates, want 3", len(first))
	}
	if first[0].Quote != "USD" || first[1].Quote != "EUR" || first[2].Quote != "SGD" {
		t.Fatalf("unexpected quote order: %+v", first)
	}

	second, err := fetchIDRRates(context.Background())
	if err != nil {
		t.Fatalf("second fetch failed: %v", err)
	}
	if len(second) != 3 {
		t.Fatalf("got %d cached rates, want 3", len(second))
	}
	if requests.Load() != 1 {
		t.Fatalf("got %d upstream requests, want 1", requests.Load())
	}
}
