package controllers

import (
	"net/http"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/utils"
)

type publicTokushohoResponse struct {
	Enabled     bool   `json:"enabled"`
	Title       string `json:"title,omitempty"`
	HTMLContent string `json:"htmlContent"`
}

// GetTokushohoPublic returns the tokushoho information for public display
// with server-sanitized HTML. Raw markdown stays on admin endpoints only.
func GetTokushohoPublic(w http.ResponseWriter, r *http.Request) {
	if r.Method != GET {
		WriteSimpleResponse(w, false, r.Method+" not supported")
		return
	}

	info := data.GetTokushohoInfo()
	resp := publicTokushohoResponse{
		Enabled: info.Enabled,
		Title:   info.Title,
	}
	if info.Enabled {
		resp.HTMLContent = utils.RenderSanitizedDocMarkdown(info.MarkdownContent)
	}

	WriteResponse(w, resp)
}
