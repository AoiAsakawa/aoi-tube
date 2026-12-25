package utils

import (
	"bytes"
	"strings"

	"github.com/microcosm-cc/bluemonday"
	log "github.com/sirupsen/logrus"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/renderer/html"
	"mvdan.cc/xurls"
)

var (
	docMarkdownRenderer = goldmark.New(
		goldmark.WithRendererOptions(
			html.WithHardWraps(),
		),
		goldmark.WithExtensions(
			extension.GFM,
			extension.NewLinkify(
				extension.WithLinkifyAllowedProtocols([][]byte{
					[]byte("http:"),
					[]byte("https:"),
				}),
				extension.WithLinkifyURLRegexp(
					xurls.Strict,
				),
			),
		),
	)

	docHTMLSanitizer = func() *bluemonday.Policy {
		p := bluemonday.UGCPolicy()
		p.RequireNoReferrerOnLinks(true)
		p.AddTargetBlankToFullyQualifiedLinks(true)
		return p
	}()
)

// RenderSanitizedDocMarkdown converts operator-authored document markdown
// (such as FAQ and tokushoho pages) into strictly sanitized HTML safe for
// direct rendering without client-side markdown parsing or HTML sanitization.
func RenderSanitizedDocMarkdown(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}

	var buf bytes.Buffer
	if err := docMarkdownRenderer.Convert([]byte(trimmed), &buf); err != nil {
		log.Errorln("failed to render document markdown:", err)
		return ""
	}

	return strings.TrimSpace(docHTMLSanitizer.Sanitize(buf.String()))
}
