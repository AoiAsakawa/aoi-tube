package controllers

import (
	"encoding/json"
	"net/http"

	"github.com/aoiasakawa/aoitube/core/data"
	"github.com/aoiasakawa/aoitube/utils"
)

type publicFAQResponse struct {
	Enabled     bool   `json:"enabled"`
	HTMLContent string `json:"htmlContent"`
}

// GetFAQPublic returns the public FAQ information with server-sanitized HTML.
// Raw markdown is omitted from public responses and stays on admin endpoints.
func GetFAQPublic(w http.ResponseWriter, r *http.Request) {
	config := data.GetFAQConfig()

	resp := publicFAQResponse{
		Enabled: config.Enabled,
	}
	if config.Enabled {
		resp.HTMLContent = utils.RenderSanitizedDocMarkdown(config.MarkdownContent)
	}

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
}
