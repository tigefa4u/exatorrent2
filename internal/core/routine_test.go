package core

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestConfigIntervalClampingAndValidation(t *testing.T) {
	ec := EngConfig{TrackerRefresh: 0, SRRefresh: -1}
	if ec.GetTR() <= 0 {
		t.Fatal("GetTR returned non-positive interval")
	}
	if ec.GetSRR() <= 0 {
		t.Fatal("GetSRR returned non-positive interval")
	}
	if err := ec.Validate(); err == nil {
		t.Fatal("zero tracker refresh validated")
	}
	ec.Normalize()
	if ec.TrackerRefresh != 60 || ec.SRRefresh != 150 {
		t.Fatalf("normalized intervals = %d/%d, want 60/150", ec.TrackerRefresh, ec.SRRefresh)
	}
	if err := ec.Validate(); err != nil {
		t.Fatalf("normalized config invalid: %v", err)
	}
	ec.TrackerListURLs = []string{"not-a-url"}
	if err := ec.Validate(); err == nil {
		t.Fatal("invalid tracker list URL validated")
	}
}

func TestCalculateSeedRatio(t *testing.T) {
	if _, ok := calculateSeedRatio(10, 0); ok {
		t.Fatal("seed ratio with zero read bytes was valid")
	}
	ratio, ok := calculateSeedRatio(10, 5)
	if !ok || ratio != 2 {
		t.Fatalf("seed ratio = (%v, %v), want (2, true)", ratio, ok)
	}
}

func TestSpecfromURLStatusError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "nope", http.StatusInternalServerError)
	}))
	defer srv.Close()
	if _, err := SpecfromURL(srv.URL); err == nil {
		t.Fatal("SpecfromURL accepted non-2xx response")
	}
}

func TestSpecfromPathStatError(t *testing.T) {
	if _, err := SpecfromPath("\x00"); err == nil {
		t.Fatal("SpecfromPath accepted invalid path")
	}
	if _, err := SpecfromPath(t.TempDir()); err == nil {
		t.Fatal("SpecfromPath accepted directory")
	}
}
