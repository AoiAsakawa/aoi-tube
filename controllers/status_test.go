package controllers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aoiasakawa/aoitube/activitypub/persistence"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/models"
)

func setupSilentModeTestDB(t *testing.T) {
	t.Helper()
	if err := data.SetupPersistence(":memory:"); err != nil {
		t.Fatalf("SetupPersistence: %v", err)
	}
	if err := data.SetAdminPassword("test-admin-pw"); err != nil {
		t.Fatalf("SetAdminPassword: %v", err)
	}
	if err := data.SetStreamTitle("Secret Test Broadcast"); err != nil {
		t.Fatalf("SetStreamTitle: %v", err)
	}
	if err := data.SetSilentStreamMode(true); err != nil {
		t.Fatalf("SetSilentStreamMode: %v", err)
	}
	if err := data.SetWebRTCEnabled(true); err != nil {
		t.Fatalf("SetWebRTCEnabled: %v", err)
	}
}

func TestGetStatusAndHydrationSilentModeAllowlist(t *testing.T) {
	setupSilentModeTestDB(t)

	// Anonymous /api/status must return allowlist offline fields and set private, no-store.
	req := httptest.NewRequest(http.MethodGet, "/api/status", nil)
	rec := httptest.NewRecorder()
	GetStatus(rec, req)

	if cc := rec.Header().Get("Cache-Control"); cc != "private, no-store" {
		t.Errorf("Cache-Control = %q, want %q", cc, "private, no-store")
	}

	var anon map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &anon); err != nil {
		t.Fatalf("unmarshal anon status: %v", err)
	}
	if anon["online"] != false {
		t.Errorf("anon online = %v, want false", anon["online"])
	}
	if anon["silentMode"] != false {
		t.Errorf("anon silentMode = %v, want false", anon["silentMode"])
	}
	if anon["dvrAvailable"] != false {
		t.Errorf("anon dvrAvailable = %v, want false", anon["dvrAvailable"])
	}
	if title, _ := anon["streamTitle"].(string); title != "" {
		t.Errorf("anon streamTitle leaked: %q", title)
	}
	if vc, exists := anon["viewerCount"]; exists && vc != float64(0) {
		t.Errorf("anon viewerCount leaked: %v", vc)
	}

	// Admin /api/status may still see silentMode=true and streamTitle.
	adminReq := httptest.NewRequest(http.MethodGet, "/api/status", nil)
	adminReq.SetBasicAuth("admin", "test-admin-pw")
	adminRec := httptest.NewRecorder()
	GetStatus(adminRec, adminReq)

	var adminResp map[string]any
	if err := json.Unmarshal(adminRec.Body.Bytes(), &adminResp); err != nil {
		t.Fatalf("unmarshal admin status: %v", err)
	}
	if adminResp["silentMode"] != true {
		t.Errorf("admin silentMode = %v, want true", adminResp["silentMode"])
	}
	// StreamTitle is only populated when core._stats has been initialized.
	if title, _ := adminResp["streamTitle"].(string); title != "" && title != "Secret Test Broadcast" {
		t.Errorf("admin streamTitle = %q, want %q", title, "Secret Test Broadcast")
	}

	// SSR HTML hydration helper must ALWAYS be anonymous even when called during silent mode.
	pub := getPublicStatusResponse()
	if pub.Online || pub.SilentMode || pub.DVRAvailable || pub.StreamTitle != "" || pub.ViewerCount != 0 || pub.LastConnectTime != nil {
		t.Errorf("getPublicStatusResponse leaked silent fields: %+v", pub)
	}
}

func TestHandleWebRTCOfferGatesBeforeOnlineCheck(t *testing.T) {
	setupSilentModeTestDB(t)

	body := bytes.NewBufferString(`{"sdp":"v=0"}`)
	req := httptest.NewRequest(http.MethodPost, "/api/webrtc/offer", body)
	rec := httptest.NewRecorder()
	HandleWebRTCOffer(rec, req)

	if strings.Contains(rec.Body.String(), "現在配信中ではありません") {
		t.Fatalf("unauthenticated offer probed online status before auth check: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "視聴する権限がありません") {
		t.Fatalf("unexpected response body: %s", rec.Body.String())
	}
}

func TestConfigAdminBypassesSocialAuthGate(t *testing.T) {
	setupSilentModeTestDB(t)
	persistence.Setup(data.GetDatastore())
	if err := data.SetRequireTwitterAuth(true); err != nil {
		t.Fatalf("SetRequireTwitterAuth: %v", err)
	}
	if err := data.SetGoogleAuthConfig(models.GoogleAuthConfiguration{ClientID: "test-client", ClientSecret: "test-secret"}); err != nil {
		t.Fatalf("SetGoogleAuthConfig: %v", err)
	}
	if err := data.SetHLSBaseURL("https://media.fiume.co"); err != nil {
		t.Fatalf("SetHLSBaseURL: %v", err)
	}

	anonReq := httptest.NewRequest(http.MethodGet, "/api/config?preview=1", nil)
	anonCfg := getConfigResponseForRequest(anonReq)
	if !anonCfg.Authentication.RequireTwitterAuth {
		t.Errorf("anonymous ?preview=1 must keep RequireTwitterAuth=true")
	}
	if anonCfg.HLSBaseURL != "https://media.fiume.co" {
		t.Errorf("anonymous HLSBaseURL = %q, want https://media.fiume.co", anonCfg.HLSBaseURL)
	}

	adminReq := httptest.NewRequest(http.MethodGet, "/api/config?preview=1", nil)
	adminReq.SetBasicAuth("admin", "test-admin-pw")
	adminCfg := getConfigResponseForRequest(adminReq)
	if adminCfg.Authentication.RequireTwitterAuth {
		t.Errorf("authenticated admin request must bypass RequireTwitterAuth")
	}
	if adminCfg.HLSBaseURL != "" {
		t.Errorf("authenticated admin request must keep HLSBaseURL empty, got %q", adminCfg.HLSBaseURL)
	}
}
