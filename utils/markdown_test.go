package utils

import (
	"strings"
	"testing"
)

func TestRenderSanitizedDocMarkdown(t *testing.T) {
	cases := []struct {
		name     string
		input    string
		forbid   []string
		contains []string
	}{
		{
			name:   "strips script tag",
			input:  "# Title\n\n<script>alert(1)</script>\n\nSafe text",
			forbid: []string{"<script", "alert(1)"},
			contains: []string{
				"<h1>Title</h1>",
				"Safe text",
			},
		},
		{
			name:   "strips img onerror",
			input:  `<img src=x onerror="alert(1)"> ok`,
			forbid: []string{"onerror", "<img"},
			contains: []string{
				"ok",
			},
		},
		{
			name:   "strips javascript link",
			input:  `[click](javascript:alert(1))`,
			forbid: []string{"javascript:", "alert(1)"},
		},
		{
			name:   "strips svg and iframe",
			input:  "<svg onload=alert(1)></svg><iframe src='https://evil.example'></iframe>\nhello",
			forbid: []string{"<svg", "onload", "<iframe"},
			contains: []string{
				"hello",
			},
		},
		{
			name:   "preserves gfm table, heading, hard wraps, and safe link",
			input:  "## FAQ\nline1\nline2\n\n| A | B |\n| - | - |\n| 1 | [docs](https://example.com) |",
			forbid: []string{"<script"},
			contains: []string{
				"<h2>FAQ</h2>",
				"<br",
				"<table>",
				`href="https://example.com"`,
				`rel="nofollow noreferrer noopener"`,
				`target="_blank"`,
			},
		},
		{
			name:   "handles malformed html safely",
			input:  "<div onclick=alert(1)><p>unclosed<b>bold",
			forbid: []string{"onclick", "alert(1)"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := RenderSanitizedDocMarkdown(tc.input)
			for _, f := range tc.forbid {
				if strings.Contains(strings.ToLower(got), strings.ToLower(f)) {
					t.Errorf("output unexpectedly contains %q: %s", f, got)
				}
			}
			for _, c := range tc.contains {
				if !strings.Contains(got, c) {
					t.Errorf("output missing %q: %s", c, got)
				}
			}
		})
	}
}
