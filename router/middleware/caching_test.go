package middleware

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSetCachingHeaders(t *testing.T) {
	for _, tc := range []struct {
		path          string
		wantImmutable bool
		wantMaxAge    string
	}{
		{"/assets/main-abc123.js", true, "max-age=2592000"},
		{"/assets/main-abc123.css", true, "max-age=2592000"},
		{"/asset-recovery.js", false, "max-age=3600"},
		{"/theme-init.js", false, "max-age=3600"},
		{"/serviceWorker.js", false, "max-age=3600"},
		{"/assets/../theme-init.js", false, "max-age=3600"},
		{"/admin/assets/settings.js", false, "max-age=3600"},
	} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("GET", tc.path, nil)
		SetCachingHeaders(rec, req)
		got := rec.Header().Get("Cache-Control")
		if !strings.Contains(got, tc.wantMaxAge) {
			t.Errorf("SetCachingHeaders(%q) = %q, want %s", tc.path, got, tc.wantMaxAge)
		}
		if hasImm := strings.Contains(got, "immutable"); hasImm != tc.wantImmutable {
			t.Errorf("SetCachingHeaders(%q) = %q, immutable=%v want %v", tc.path, got, hasImm, tc.wantImmutable)
		}
	}
}

func TestSetHeadersXXSSProtection(t *testing.T) {
	rec := httptest.NewRecorder()
	SetHeaders(rec, "nonce-test123")
	if got := rec.Header().Get("X-XSS-Protection"); got != "0" {
		t.Errorf("X-XSS-Protection = %q, want 0", got)
	}
}
