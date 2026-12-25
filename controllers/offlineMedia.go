package controllers

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/aoiasakawa/aoitube/config"
	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/utils"
)

// GetOfflineMedia serves the configured offline media (image or mp4) via
// http.ServeContent for ETag/304, Range/206 (iOS MP4 playback), and zero
// full-file heap buffering.
func GetOfflineMedia(w http.ResponseWriter, r *http.Request) {
	filename := data.GetOfflineMediaPath()
	if filename == "" {
		http.NotFound(w, r)
		return
	}

	mediaPath := filepath.Join(config.DataDirectory, filepath.Base(filename))
	f, err := os.Open(mediaPath) //nolint:gosec
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()

	fi, err := f.Stat()
	if err != nil || !fi.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}

	contentType := "application/octet-stream"
	switch strings.ToLower(filepath.Ext(filename)) {
	case ".mp4":
		contentType = "video/mp4"
	case ".jpg", ".jpeg":
		contentType = "image/jpeg"
	case ".png":
		contentType = "image/png"
	case ".gif":
		contentType = "image/gif"
	case ".webp":
		contentType = "image/webp"
	}

	cacheTime := utils.GetCacheDurationSecondsForPath(mediaPath)
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("ETag", fmt.Sprintf(`"%x-%x"`, fi.ModTime().UnixNano(), fi.Size()))
	w.Header().Set("Cache-Control", "public, max-age="+strconv.Itoa(cacheTime))
	w.Header().Set("X-Content-Type-Options", "nosniff")

	http.ServeContent(w, r, filepath.Base(mediaPath), fi.ModTime(), f)
}
