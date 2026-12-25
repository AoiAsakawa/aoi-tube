package controllers

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/metrics"
)

func TestReportPlaybackMetricsSilentModeAuthAndValidation(t *testing.T) {
	dbFile := t.TempDir() + "/playback_ctrl_test.db"
	if err := data.SetupPersistence(dbFile); err != nil {
		t.Fatalf("SetupPersistence: %v", err)
	}
	if err := data.SetAdminPassword("test-pass"); err != nil {
		t.Fatalf("SetAdminPassword: %v", err)
	}
	if err := data.SetSilentStreamMode(true); err != nil {
		t.Fatalf("SetSilentStreamMode: %v", err)
	}

	// Anonymous request during silent mode must be rejected with 403.
	anonReq := httptest.NewRequest(http.MethodPost, "/api/metrics/playback", bytes.NewBufferString(`{"protocol":"ll-hls","bandwidth":4000,"errors":0}`))
	anonRec := httptest.NewRecorder()
	ReportPlaybackMetrics(anonRec, anonReq)
	if anonRec.Code != http.StatusForbidden {
		t.Fatalf("anonymous silent-mode POST status = %d, want 403", anonRec.Code)
	}

	// Admin Basic Auth request during silent mode must succeed and record sample.
	adminReq := httptest.NewRequest(http.MethodPost, "/api/metrics/playback", bytes.NewBufferString(`{"protocol":"ll-hls","bandwidth":4200,"latency":2.3,"downloadDuration":0.6,"errors":0,"qualityVariantChanges":1}`))
	adminReq.SetBasicAuth("admin", "test-pass")
	adminRec := httptest.NewRecorder()
	ReportPlaybackMetrics(adminRec, adminReq)
	if adminRec.Code != http.StatusOK {
		t.Fatalf("admin silent-mode POST status = %d, want 200 (body=%s)", adminRec.Code, adminRec.Body.String())
	}

	snap := metrics.GetCurrentPlaybackSnapshot()
	if snap.ReportingViewers < 1 || snap.MedianBandwidth == nil || *snap.MedianBandwidth != 4200 {
		t.Fatalf("snapshot after admin POST = %+v, want reporting>=1 and bandwidth=4200", snap)
	}

	// Non-POST method returns 405.
	getReq := httptest.NewRequest(http.MethodGet, "/api/metrics/playback", nil)
	getRec := httptest.NewRecorder()
	ReportPlaybackMetrics(getRec, getReq)
	if getRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("GET status = %d, want 405", getRec.Code)
	}
}
