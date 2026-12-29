package core

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	idrRatesTTL     = time.Hour
	idrRatesMaxBody = 1 << 20
)

var idrQuotes = []string{"USD", "EUR", "GBP", "JPY", "SGD", "MYR", "AUD", "CAD", "CHF", "CNY"}

var (
	frankfurterRatesURL = "https://api.frankfurter.dev/v2/rates?base=IDR&quotes=" + strings.Join(idrQuotes, ",")
	frankfurterClient   = &http.Client{Timeout: 10 * time.Second}
	idrRatesMu          sync.Mutex
	idrRatesCache       []FrankfurterRate
	idrRatesFetchedAt   time.Time
)

type FrankfurterRate struct {
	Date  string  `json:"date"`
	Base  string  `json:"base"`
	Quote string  `json:"quote"`
	Rate  float64 `json:"rate"`
}

func IDRRatesAPI(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	rates, err := fetchIDRRates(r.Context())
	if err != nil {
		Warn.Printf("Frankfurter IDR rates fetch failed: %v\n", err)
		writeJSONResponse(w, http.StatusBadGateway, map[string]string{"error": "Could not load exchange rates"})
		return
	}
	writeJSONResponse(w, http.StatusOK, rates)
}

func fetchIDRRates(ctx context.Context) ([]FrankfurterRate, error) {
	idrRatesMu.Lock()
	defer idrRatesMu.Unlock()
	if len(idrRatesCache) > 0 && time.Since(idrRatesFetchedAt) < idrRatesTTL {
		return idrRatesCache, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, frankfurterRatesURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	res, err := frankfurterClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errors.New("frankfurter returned an unexpected status")
	}
	var raw []FrankfurterRate
	if err := json.NewDecoder(io.LimitReader(res.Body, idrRatesMaxBody)).Decode(&raw); err != nil {
		return nil, err
	}
	order := make(map[string]int, len(idrQuotes))
	for i, quote := range idrQuotes {
		order[quote] = i
	}
	rates := make([]FrankfurterRate, 0, len(raw))
	for _, entry := range raw {
		if entry.Quote == "" || entry.Rate <= 0 {
			continue
		}
		rates = append(rates, entry)
	}
	if len(rates) == 0 {
		return nil, errors.New("frankfurter returned no rates")
	}
	sort.SliceStable(rates, func(i, j int) bool {
		left, leftOK := order[rates[i].Quote]
		right, rightOK := order[rates[j].Quote]
		if !leftOK {
			left = len(idrQuotes)
		}
		if !rightOK {
			right = len(idrQuotes)
		}
		return left < right
	})
	idrRatesCache = rates
	idrRatesFetchedAt = time.Now()
	return rates, nil
}
