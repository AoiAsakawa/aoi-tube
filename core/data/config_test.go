package data

import (
	"path/filepath"
	"testing"
	"time"
)

func TestVerifyAdminPasswordBcryptCache(t *testing.T) {
	origStore := _datastore
	tmpDB := filepath.Join(t.TempDir(), "test.db")
	if err := SetupPersistence(tmpDB); err != nil {
		t.Fatalf("SetupPersistence failed: %v", err)
	}
	defer func() {
		_ = _datastore.DB.Close()
		_datastore = origStore
		adminPasswordCache.mu.Lock()
		adminPasswordCache.valid = false
		adminPasswordCache.storedHash = ""
		adminPasswordCache.mu.Unlock()
	}()

	adminPasswordCache.mu.Lock()
	adminPasswordCache.valid = false
	adminPasswordCache.storedHash = ""
	adminPasswordCache.mu.Unlock()

	if err := SetAdminPassword("super-secret-pass-1"); err != nil {
		t.Fatalf("SetAdminPassword failed: %v", err)
	}

	// Wrong password must fail and never populate cache.
	if VerifyAdminPassword("wrong-pass") {
		t.Fatal("expected wrong password to be rejected")
	}
	adminPasswordCache.mu.RLock()
	validAfterWrong := adminPasswordCache.valid
	adminPasswordCache.mu.RUnlock()
	if validAfterWrong {
		t.Fatal("wrong password must not populate cache")
	}

	// First valid check populates cache.
	if !VerifyAdminPassword("super-secret-pass-1") {
		t.Fatal("expected valid password to succeed")
	}
	adminPasswordCache.mu.RLock()
	cached := adminPasswordCache.valid
	adminPasswordCache.mu.RUnlock()
	if !cached {
		t.Fatal("expected valid password to populate cache")
	}

	// Subsequent valid check should hit fast cache (sub-millisecond).
	start := time.Now()
	for i := 0; i < 50; i++ {
		if !VerifyAdminPassword("super-secret-pass-1") {
			t.Fatal("expected cached valid password to succeed")
		}
	}
	if elapsed := time.Since(start); elapsed > 100*time.Millisecond {
		t.Fatalf("expected cached bcrypt checks to be fast, took %v", elapsed)
	}

	// Wrong password still rejected even when cache is warm.
	if VerifyAdminPassword("wrong-pass") {
		t.Fatal("expected wrong password to be rejected with warm cache")
	}

	// Changing stored password hash invalidates old cache entry immediately.
	if err := SetAdminPassword("super-secret-pass-2"); err != nil {
		t.Fatalf("SetAdminPassword update failed: %v", err)
	}
	if VerifyAdminPassword("super-secret-pass-1") {
		t.Fatal("expected old password to be rejected after hash change")
	}
	if !VerifyAdminPassword("super-secret-pass-2") {
		t.Fatal("expected new password to succeed after hash change")
	}
}
