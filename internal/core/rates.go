package core

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	ratesCacheTTL = time.Hour
	ratesMaxBody  = 1 << 20
)

var supportedCurrencies = []string{"IDR", "USD", "EUR", "GBP", "JPY", "SGD", "MYR", "AUD", "CAD", "CHF", "CNY"}

var (
	frankfurterRatesBaseURL = "https://api.frankfurter.dev/v2/rates"
	frankfurterClient       = &http.Client{Timeout: 10 * time.Second}
	ratesMu                 sync.Mutex
	ratesCache              = make(map[string][]FrankfurterRate)
	ratesFetchedAt          = make(map[string]time.Time)
)

type FrankfurterRate struct {
	Date  string  `json:"date"`
	Base  string  `json:"base"`
	Quote string  `json:"quote"`
	Rate  float64 `json:"rate"`
}

func CurrencyRatesAPI(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if _, _, _, err := authHelper(w, r); err != nil {
		return
	}
	base := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("base")))
	if base == "" {
		base = "IDR"
	}
	if _, ok := supportedCurrency(base); !ok {
		writeJSONResponse(w, http.StatusBadRequest, map[string]string{"error": "Unsupported currency"})
		return
	}
	rates, err := fetchCurrencyRates(r.Context(), base)
	if err != nil {
		Warn.Printf("Frankfurter %s rates fetch failed: %v\n", base, err)
		writeJSONResponse(w, http.StatusBadGateway, map[string]string{"error": "Could not load exchange rates"})
		return
	}
	writeJSONResponse(w, http.StatusOK, rates)
}

func supportedCurrency(code string) ([]string, bool) {
	for _, currency := range supportedCurrencies {
		if currency == code {
			return quotesForBase(code), true
		}
	}
	return nil, false
}

func quotesForBase(base string) []string {
	quotes := make([]string, 0, len(supportedCurrencies)-1)
	if base != "IDR" {
		quotes = append(quotes, "IDR")
	}
	for _, code := range supportedCurrencies {
		if code == base || code == "IDR" {
			continue
		}
		quotes = append(quotes, code)
	}
	return quotes
}

func frankfurterRatesURL(base string) string {
	query := url.Values{}
	query.Set("base", base)
	query.Set("quotes", strings.Join(quotesForBase(base), ","))
	return frankfurterRatesBaseURL + "?" + query.Encode()
}

func fetchCurrencyRates(ctx context.Context, base string) ([]FrankfurterRate, error) {
	base = strings.ToUpper(strings.TrimSpace(base))
	quotes, ok := supportedCurrency(base)
	if !ok {
		return nil, errors.New("unsupported currency")
	}
	ratesMu.Lock()
	defer ratesMu.Unlock()
	if cached := ratesCache[base]; len(cached) > 0 && time.Since(ratesFetchedAt[base]) < ratesCacheTTL {
		return cached, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, frankfurterRatesURL(base), nil)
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
	if err := json.NewDecoder(io.LimitReader(res.Body, ratesMaxBody)).Decode(&raw); err != nil {
		return nil, err
	}
	order := make(map[string]int, len(quotes))
	for i, quote := range quotes {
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
			left = len(quotes)
		}
		if !rightOK {
			right = len(quotes)
		}
		return left < right
	})
	ratesCache[base] = rates
	ratesFetchedAt[base] = time.Now()
	return rates, nil
}
