package media

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/aoiasakawa/aoitube/config"
	"github.com/aoiasakawa/aoitube/utils"
	log "github.com/sirupsen/logrus"
)

const (
	maxImagePixels = 40_000_000 // 40 MP decompression-bomb guard
	optTimeout     = 20 * time.Second
)

var (
	publicNameRe = regexp.MustCompile(`^(offline|poster|notification|logo)-[0-9a-f]{16}\.(webp|jpg|png|gif)$`)

	derivedDirOverride string

	webpProbeOnce sync.Once
	webpSupported bool

	registryMu sync.RWMutex
	registry   = map[string]AssetMeta{}
)

// AssetMeta describes an optimized public derived media asset.
type AssetMeta struct {
	Kind        string
	Filename    string
	URL         string
	Path        string
	ContentType string
	Hash        string
	Width       int
	Height      int
	Size        int64
}

// DerivedDir returns the directory storing immutable derived public assets.
func DerivedDir() string {
	if derivedDirOverride != "" {
		return derivedDirOverride
	}
	return filepath.Join(config.DataDirectory, "derived")
}

// SupportsLibWebP probes once whether ffmpeg provides the libwebp encoder.
func SupportsLibWebP(ffmpegPath string) bool {
	webpProbeOnce.Do(func() {
		if ffmpegPath == "" {
			return
		}
		out, err := exec.Command(ffmpegPath, "-hide_banner", "-encoders").Output() //nolint:gosec
		if err != nil {
			return
		}
		webpSupported = bytes.Contains(out, []byte("libwebp"))
	})
	return webpSupported
}

// GetAsset returns metadata for the active derived asset of kind.
func GetAsset(kind string) (AssetMeta, bool) {
	registryMu.RLock()
	meta, ok := registry[kind]
	registryMu.RUnlock()
	if !ok {
		return AssetMeta{}, false
	}
	if _, err := os.Stat(meta.Path); err != nil {
		return AssetMeta{}, false
	}
	return meta, true
}

// ClearAsset removes the active derived asset entry for kind.
func ClearAsset(kind string) {
	registryMu.Lock()
	delete(registry, kind)
	registryMu.Unlock()
}

// ResolvePublicFile validates a requested /media/public/<name> filename and
// resolves it strictly inside DerivedDir().
func ResolvePublicFile(name string) (AssetMeta, bool) {
	if !publicNameRe.MatchString(name) {
		return AssetMeta{}, false
	}
	full := filepath.Join(DerivedDir(), name)
	fi, err := os.Stat(full)
	if err != nil || !fi.Mode().IsRegular() {
		return AssetMeta{}, false
	}
	ext := strings.ToLower(filepath.Ext(name))
	ct := "application/octet-stream"
	switch ext {
	case ".webp":
		ct = "image/webp"
	case ".jpg":
		ct = "image/jpeg"
	case ".png":
		ct = "image/png"
	case ".gif":
		ct = "image/gif"
	}
	parts := strings.SplitN(strings.TrimSuffix(name, ext), "-", 2)
	hash := ""
	kind := ""
	if len(parts) == 2 {
		kind, hash = parts[0], parts[1]
	}
	return AssetMeta{
		Kind:        kind,
		Filename:    name,
		URL:         "/media/public/" + name,
		Path:        full,
		ContentType: ct,
		Hash:        hash,
		Size:        fi.Size(),
	}, true
}

// OptimizePublicImage validates srcPath, preserves the original file, writes a
// resized/re-encoded immutable derivative under DerivedDir(), and registers it.
func OptimizePublicImage(ffmpegPath, srcPath, kind string) (AssetMeta, error) {
	switch kind {
	case "offline", "poster", "notification", "logo":
	default:
		return AssetMeta{}, fmt.Errorf("unsupported media kind: %s", kind)
	}

	ext := strings.ToLower(filepath.Ext(srcPath))
	if ext == ".mp4" || ext == ".svg" || ext == ".gif" {
		return AssetMeta{}, errors.New("skipping non-static or unsupported format")
	}

	f, err := os.Open(srcPath) //nolint:gosec
	if err != nil {
		return AssetMeta{}, err
	}
	cfg, _, decErr := image.DecodeConfig(f)
	_ = f.Close()
	if decErr != nil {
		return AssetMeta{}, fmt.Errorf("decode image config: %w", decErr)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > maxImagePixels {
		return AssetMeta{}, fmt.Errorf("invalid image dimensions %dx%d", cfg.Width, cfg.Height)
	}

	if err := os.MkdirAll(DerivedDir(), 0o755); err != nil {
		return AssetMeta{}, err
	}

	outExt := ".webp"
	outCT := "image/webp"
	var vf string
	var codecArgs []string
	switch kind {
	case "notification":
		// OGP crawlers (X, Discord, LINE) require JPEG for reliable previews.
		outExt = ".jpg"
		outCT = "image/jpeg"
		vf = "scale=1200:630:force_original_aspect_ratio=decrease,pad=1200:630:(ow-iw)/2:(oh-ih)/2:black"
		codecArgs = []string{"-q:v", "3"}
	case "logo":
		if !SupportsLibWebP(ffmpegPath) {
			return AssetMeta{}, errors.New("libwebp unavailable")
		}
		vf = "scale='min(512,iw)':-2:flags=lanczos"
		codecArgs = []string{"-c:v", "libwebp", "-quality", "85"}
	default: // offline, poster
		if !SupportsLibWebP(ffmpegPath) {
			return AssetMeta{}, errors.New("libwebp unavailable")
		}
		vf = "scale='min(1280,iw)':-2:flags=lanczos"
		codecArgs = []string{"-c:v", "libwebp", "-quality", "82"}
	}

	tmpPath := filepath.Join(DerivedDir(), fmt.Sprintf(".tmp-%s-%d%s", kind, time.Now().UnixNano(), outExt))
	defer func() { _ = os.Remove(tmpPath) }()

	args := []string{
		"-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-threads", "1",
		"-i", srcPath,
		"-vf", vf,
		"-frames:v", "1",
	}
	args = append(args, codecArgs...)
	args = append(args, tmpPath)

	cmd := exec.Command(ffmpegPath, args...) //nolint:gosec
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return AssetMeta{}, fmt.Errorf("ffmpeg optimize %s: %w (%s)", kind, err, strings.TrimSpace(stderr.String()))
	}

	hash, size, err := hashFile(tmpPath)
	if err != nil {
		return AssetMeta{}, err
	}
	shortHash := hash[:16]
	filename := fmt.Sprintf("%s-%s%s", kind, shortHash, outExt)
	finalPath := filepath.Join(DerivedDir(), filename)

	if err := utils.Move(tmpPath, finalPath); err != nil {
		return AssetMeta{}, err
	}

	w, h := cfg.Width, cfg.Height
	switch kind {
	case "notification":
		w, h = 1200, 630
	case "logo":
		if w > 512 {
			h = evenDim(h * 512 / w)
			w = 512
		}
	default: // offline, poster
		if w > 1280 {
			h = evenDim(h * 1280 / w)
			w = 1280
		}
	}
	if df, err := os.Open(finalPath); err == nil { //nolint:gosec
		if dcfg, _, err := image.DecodeConfig(df); err == nil && dcfg.Width > 0 && dcfg.Height > 0 {
			w, h = dcfg.Width, dcfg.Height
		}
		_ = df.Close()
	}

	meta := AssetMeta{
		Kind:        kind,
		Filename:    filename,
		URL:         "/media/public/" + filename,
		Path:        finalPath,
		ContentType: outCT,
		Hash:        shortHash,
		Width:       w,
		Height:      h,
		Size:        size,
	}

	registryMu.Lock()
	registry[kind] = meta
	registryMu.Unlock()

	log.Infof("media: optimized %s -> %s (%dx%d, %d bytes)", kind, filename, w, h, size)
	return meta, nil
}

// BackfillExisting generates optimized derivatives for any pre-existing public
// images in data/ in a low-priority background goroutine, skipping while live.
func BackfillExisting(ffmpegPath string, sources map[string]string, isOnline func() bool) {
	go func() {
		time.Sleep(2 * time.Second)
		for kind, relPath := range sources {
			if relPath == "" {
				continue
			}
			for isOnline != nil && isOnline() {
				time.Sleep(15 * time.Second)
			}
			full := filepath.Join(config.DataDirectory, relPath)
			if _, err := os.Stat(full); err != nil {
				continue
			}
			if _, err := OptimizePublicImage(ffmpegPath, full, kind); err != nil {
				log.Debugf("media: backfill skipped %s (%s): %v", kind, relPath, err)
			}
		}
	}()
}

// ProbeImageDimensions reads width/height without loading full pixel data.
func ProbeImageDimensions(filePath string) (int, int) {
	f, err := os.Open(filePath) //nolint:gosec
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	cfg, _, err := image.DecodeConfig(f)
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

func evenDim(v int) int {
	if v < 2 {
		return 2
	}
	if v%2 != 0 {
		return v + 1
	}
	return v
}

func hashFile(path string) (string, int64, error) {
	f, err := os.Open(path) //nolint:gosec
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return "", 0, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}
