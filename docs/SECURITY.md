# Security Policy

AoiTube appreciates efforts to improve the security of the software
and follow the [GitHub coordinated disclosure of security vulnerabilities](https://docs.github.com/en/code-security/security-advisories/about-coordinated-disclosure-of-security-vulnerabilities#about-reporting-and-disclosing-vulnerabilities-in-projects-on-github)
for responsible disclosure and prompt mitigation.

## Supported Versions

The latest version of AoiTube is seen as the supported version. As a small project we are unable to support previous versions and urge users of the software to stay up to date.

## Security Posture (AoiTube (AoiAsakawa/aoi-tube) fork)

The measures below are implemented in this fork and verified in code.

### Authentication & passwords

- **bcrypt hashing** for the admin password; inputs longer than bcrypt's
  72-byte limit are pre-hashed with SHA-512 so long passphrases still work
  (`utils/hashing.go`). Successful verifications are cached by SHA-256 digest
  with automatic invalidation when the stored hash changes, preventing
  per-HLS-request CPU spikes during silent-mode viewing.
- **Auth rate limiting**: 5 failed attempts within a 5-minute window trips a
  15-minute per-IP lockout (`router/middleware/auth.go`). The attempt map is
  pruned and capped to prevent memory growth.
- **Admin isolation via Cloudflare Access / Tunnel**: production deployments
  can expose `/admin` solely through a remotely managed Cloudflare Tunnel on a
  separate hostname protected by Access policies and origin JWT verification,
  with CSRF `Origin` checks on unsafe HTTP methods and WebSocket upgrades.
- **OAuth 2.0** for viewer login (X with PKCE, Discord, Google, GitHub);
  state/nonce/verifier values come from `crypto/rand`.

### Trusted-proxy client identification

Client-IP headers (`CF-Connecting-IP`, `X-Forwarded-For`, `X-Real-IP`) are
only honored when the direct peer is a **trusted proxy**
(`utils/clientId.go`); otherwise the socket address is used. Loopback/LAN
peers and Cloudflare's published edge ranges are trusted by default; add
proxies with the `OWNCAST_TRUSTED_PROXIES` environment variable
(comma-separated CIDRs, or `all` — which logs a spoofing warning). This
prevents header forgery from defeating per-IP rate limits and bans.

### Playback & archive access gates (enforced server-side, per request)

- **Live playback** (`canViewStream`, applied to every HLS request, DVR,
  WebRTC offer, and silent-mode `/api/metrics/playback` report): silent (test)
  mode returns an allowlisted offline response with `Cache-Control: private, no-store`
  to anonymous callers and restricts playback/telemetry to admins and
  moderators. WebRTC checks auth before checking online status to avoid
  probing silent broadcasts.
- **Dedicated HLS origin (`hlsBaseUrl`)**: `/hls/` emits single-source CORS
  headers from an allowlist while keeping authenticated admin requests
  same-origin.
- **Encrypted SRT ingest (`core/srt`)**: enforces AES-256 (`pbkeylen=32`) with
  a 10–79 character passphrase and a public `streamid` separate from the RTMP
  stream key.
- **Recorded archives**: three access tiers — `public`, `authenticated`,
  `paid`. Every playlist/segment/event request re-checks the gate
  (`canViewArchive` in `controllers/archives.go`); paid access requires a
  recorded purchase entitlement (`HasPurchasedArchive`, test payments
  excluded). Archive media offloaded to S3 is **proxied through the
  server**, never linked directly, so the gate stays authoritative with a
  private bucket. Recordings are not offloaded while live S3 distribution is
  on, because that needs a publicly readable bucket.
- **Path traversal**: the HLS and archive handlers reject `..` and enforce
  path prefixes; file paths are sanitized with `filepath.Base()`.

### Payment security

- **Completion is recorded only from provider-confirmed facts** — a success
  redirect alone never confirms a payment, and amounts are taken from the
  provider (or the blockchain), never from the client.
- **Stripe**: the webhook signing secret is mandatory — unsigned webhooks are
  rejected. Signatures are HMAC-SHA256 with a timestamp tolerance; the
  redirect path independently fetches the Checkout Session and requires
  `payment_status == "paid"`.
- **PayPay**: signed API requests, mandatory webhook signature, plus an API
  re-check of the payment details.
- **PayPal**: webhook bodies are not trusted; the capture is fetched from the
  PayPal API and verified (status `COMPLETED`, matching `custom_id`, amount).
- **Metamask/crypto**: on-chain verification (recipient, success status,
  ERC-20 transfer logs; Bitcoin via UTXO check) — fail-closed, with amounts
  read from the chain.
- **Ko-fi**: verification token required and compared in constant time
  (`crypto/subtle`); transaction IDs are deduplicated.
- **Single consumption**: pending payments are claimed exactly once
  (`ClaimPendingDonation`), so a webhook and a redirect can't double-confirm;
  `DonationExistsForPayment` deduplicates replays.
- **Limits**: amounts capped at 1,000,000 (major units), messages at 500
  characters, display names at 100 characters. Sandbox/test payments are
  flagged `is_test` and excluded from stats and entitlements.

### Secret handling

Admin GET APIs mask stored secrets (OAuth client secrets, API secrets,
webhook secrets, verification tokens, the S3 secret key) as `********`;
submitting the masked value back preserves the stored secret
(`controllers/admin/serverConfig.go` and the payment config handlers).

Database backups uploaded to S3 are encrypted with AES-256-GCM under a key
derived (HKDF-SHA256) from the S3 secret key, with a fresh salt and nonce
per file (`core/storageproviders/backupCrypto.go`). A backup holds every
secret in the database, and object names are predictable, so a bucket that
becomes readable through a public domain, an ACL or a policy must not expose
it. S3 backups are pruned to the same retention count as local ones.

### Input validation & headers

- Chat messages are HTML-sanitized server-side (bluemonday); FAQ and
  Tokushoho markdown are rendered and sanitized server-side (`goldmark` +
  `bluemonday`).
- JSON config bodies are capped at 15 MB; `/api/metrics/playback` is capped at
  4 KB with strict finite range checks; upload endpoints use
  `http.MaxBytesReader` with per-type limits.
- Responses carry `Content-Security-Policy` (128-bit cryptographic nonce on
  SPA fallback HTML), `X-Frame-Options: SAMEORIGIN`,
  `X-Content-Type-Options: nosniff`, and `X-XSS-Protection: 0`
  (`router/middleware/headers.go`).

### WebSocket

Browser connections must present an `Origin` matching the request host or the
configured server URL; requests without an Origin header (desktop
integrations, OBS browser sources, bots) are allowed. Additional origins can
be allowed via `OWNCAST_ALLOWED_WS_ORIGINS` (comma-separated hostnames, or
`*`).

## Reporting a Vulnerability

To report a security issue with this fork, [open an issue](https://github.com/AoiAsakawa/aoi-tube/issues/new) on the GitHub repository and *do not* mention vulnerability details in the issue.

For the original Owncast project, please report to the [upstream repository](https://github.com/owncast/owncast).
