package middleware

import (
	"net/http"
	"path"
	"strconv"
	"strings"

	"github.com/aoiasakawa/aoitube/utils"
)

// DisableCache writes the disable cache header on the responses.
func DisableCache(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Expires", "Thu, 1 Jan 1970 00:00:00 GMT")
}

func setCacheSeconds(seconds int, w http.ResponseWriter, immutable bool) {
	value := "public, max-age=" + strconv.Itoa(seconds)
	if immutable {
		value += ", immutable"
	}
	w.Header().Set("Cache-Control", value)
}

// SetCachingHeaders will set the cache control header of a response.
func SetCachingHeaders(w http.ResponseWriter, r *http.Request) {
	cleaned := path.Clean("/" + r.URL.Path)
	immutable := strings.HasPrefix(cleaned, "/assets/")
	setCacheSeconds(utils.GetCacheDurationSecondsForPath(r.URL.Path), w, immutable)
}
