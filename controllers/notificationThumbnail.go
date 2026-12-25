package controllers

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/aoiasakawa/aoitube/config"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/core/media"
)

// GetNotificationThumbnail serves the notification thumbnail image (preferring
// the 1200x630 JPEG derivative for OGP crawler compatibility) with ETag/304.
func GetNotificationThumbnail(w http.ResponseWriter, r *http.Request) {
	if meta, ok := media.GetAsset("notification"); ok {
		f, err := os.Open(meta.Path) //nolint:gosec
		if err == nil {
			defer f.Close()
			if fi, err := f.Stat(); err == nil && fi.Mode().IsRegular() {
				w.Header().Set("Content-Type", meta.ContentType)
				w.Header().Set("ETag", `"`+meta.Hash+`"`)
				w.Header().Set("Cache-Control", "public, max-age=3600")
				http.ServeContent(w, r, meta.Filename, fi.ModTime(), f)
				return
			}
		}
	}

	filename := data.GetNotificationThumbnailPath()
	if filename == "" {
		GetCompatibleLogo(w, r)
		return
	}

	mediaPath := filepath.Join(config.DataDirectory, filepath.Base(filename))
	f, err := os.Open(mediaPath) //nolint:gosec
	if err != nil {
		GetCompatibleLogo(w, r)
		return
	}
	defer f.Close()

	fi, err := f.Stat()
	if err != nil || !fi.Mode().IsRegular() {
		GetCompatibleLogo(w, r)
		return
	}

	ext := strings.ToLower(filepath.Ext(filename))
	switch ext {
	case ".jpg", ".jpeg":
		w.Header().Set("Content-Type", "image/jpeg")
	case ".png":
		w.Header().Set("Content-Type", "image/png")
	case ".gif":
		w.Header().Set("Content-Type", "image/gif")
	case ".webp":
		w.Header().Set("Content-Type", "image/webp")
	default:
		w.Header().Set("Content-Type", "application/octet-stream")
	}

	w.Header().Set("ETag", fmt.Sprintf(`"%x-%x"`, fi.ModTime().UnixNano(), fi.Size()))
	w.Header().Set("Cache-Control", "public, max-age=3600")
	http.ServeContent(w, r, filepath.Base(mediaPath), fi.ModTime(), f)
}
