package controllers

import (
	"net/http"
	"os"
	"strings"

	"github.com/aoiasakawa/aoitube/core/media"
)

// ServePublicMedia serves immutable content-hashed public derived assets from
// /media/public/<kind>-<hash>.<ext> using http.ServeContent (ETag/304,
// Range/206, HEAD, zero full-file heap buffering).
func ServePublicMedia(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/media/public/")
	meta, ok := media.ResolvePublicFile(name)
	if !ok {
		http.NotFound(w, r)
		return
	}

	f, err := os.Open(meta.Path) //nolint:gosec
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

	w.Header().Set("Content-Type", meta.ContentType)
	w.Header().Set("ETag", `"`+meta.Hash+`"`)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	http.ServeContent(w, r, meta.Filename, fi.ModTime(), f)
}
