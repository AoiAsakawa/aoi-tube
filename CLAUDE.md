# CLAUDE.md - AoiTube プロジェクトコンテキスト

このファイルはClaude AI（Claude Code等）がAoiTubeのコードベースを理解するためのコンテキストを提供します。コード・コミットメッセージ・ドキュメントは英語で統一します（例外はこのファイル、README.ja.md、i18n/ローカライズ資産のみ）。

> **バージョン**: 0.3.0-beta.7（ベースは Owncast v0.1.1 + v0.2.5からの選択的移植）

## プロジェクト概要

AoiTubeはセルフホスト型のライブストリーミングサーバーです（[Owncast](https://github.com/owncast/owncast) のフォーク）。OBS等からRTMPで配信を受け取り、HLS/LL-HLS/WebRTCで視聴者に配信します。

**Owncastからの主な追加機能**:

- 日本語ファーストUI + 5言語i18n（ja/en/zh/zh-TW/ko、視聴者+管理画面）
- **LL-HLS**（1秒セグメントfMP4、実測2-5秒）・**WebRTC**（実験的、1秒以下、Pion SFU）+ 実測レイテンシ/解像度バッジ
- ソーシャル認証6種: X OAuth2+PKCE（GIF絵文字）/ Discord / Google / GitHub / IndieAuth / Fediverse。**認証ガバナンス**: ソフト削除（失効=可逆）、監査ログ、運営者による手動復活・アカウント統合・モデレーター管理
- **購入システム**（投げ銭ではなくサービス購入の体裁）: スーパーチャット（YouTube準拠の金額ティア色）+ 画面演出8種（¥300〜¥10,000固定価格・サーバー強制、**全てCSS描画**・価格ティア順に豪華化）+ アーカイブPPV。**基準通貨は設定可能**（既定JPY、国際運用対応）
- **コインウォレット**（プリペイド・台帳ベース）: チャージ（Stripe/PayPal・ボーナス%）⇄ 直接課金の切替、残高でスパチャ/ギフト/PPVを支払い。**売上はチャージ時計上**（コイン払いは二重計上せずランキングのみ反映）。管理: 未使用残高（負債）表示・ユーザー別の残高/手動付与/台帳履歴
- 決済6種: PayPay（サンドボックス/本番キー分離）/ PayPal / Stripe / Metamask暗号資産（マルチチェーン・オンチェーン検証）/ Ko-fi / Doneru
- **録画・アーカイブ**: 3層アクセス（公開/会員限定/有料）、replay.mp4無劣化リマックス、チャット・演出同期リプレイ、容量表示、タイトル編集、保持数制限（売り物保護付き）
- **追っかけ再生（ライブDVR）**: ライブプレイヤーの統一シークバーで配信開始まで巻き戻し（YouTube風）。ライブ端は低遅延LL-HLS、巻き戻すと録画ソースへ透過切替
- **外部配信ソース**（AWS IVS / IVS互換）: 配信をマネージドサービスに委譲し、自ホストのトランスコードなしで視聴
- **サポーターランキング** / **配信スケジュール**（オフライン画面に次回予定）
- **購入管理**（管理画面: 種類フィルタ・手動付与・取消）+ 購入者向け購入履歴
- S3/R2メディアオフロード + 自動DBバックアップ + `-restoreFromS3` ワンコマンド移行
- RTMPS（ネイティブTLS終端）、サイレントテストモード、チャット履歴の配信セッションスコープ
- 特商法表記・FAQページ（購入体裁、markdown管理）

## 技術スタック

- **バックエンド**: Go 1.26、SQLite（sqlc）、aws-sdk-go-v2（S3/R2）、Pion WebRTC v4、gosrt v0.15（AES-256 SRT）（moduleパス: `github.com/aoiasakawa/aoitube`）
- **フロントエンド**: Vite 8（rolldown）/ React 19 / TypeScript 6 / react-router 7 / Ant Design 6 / Zustand / react-i18next / hls.js（プレイヤーエンジン、**video.jsは撤去**）
- **テスト**: Vitest 4 / Testing Library / Storybook 10（react-viteフレームワーク）
- **ストリーミング**: SRT（AES-256）/ RTMP / RTMPS 入力 → FFmpeg → HLS / LL-HLS 出力 + オンデマンド WebRTC 1080p60 tee
- **リンタ**: ESLint 10（flat config）+ Prettier、golangci-lint v2

## ディレクトリ構成

```
/
├── main.go                 # エントリーポイント（-restoreFromS3等のCLIフラグ）
├── config/                 # 設定定数（StaticVersionNumber等）
├── core/
│   ├── data/              # データストア（SQLite設定読み書き）
│   ├── chat/              # チャット（persistence=履歴+2hプルーナー、pruner）
│   ├── transcoder/        # FFmpeg（transcoder.go=HLS、llhls.go=LL-HLS）
│   ├── recording/         # 録画・アーカイブ（recorder.go、S3オフロード）
│   ├── storageproviders/  # s3Storage.go(ライブHLS)+archiveS3.go(アーカイブ/バックアップ)
│   ├── webrtc/            # オンデマンドSFU（最大1080p60）+ FLV GOPキャッシュ
│   ├── srt/               # pure-Go AES-256暗号化SRT受信（gosrt）
│   ├── ingest/            # 世代管理付き入力セッション調整（RTMP/RTMPS/SRT）
│   ├── rtmp/              # RTMP/RTMPS受信
│   └── backup.go          # 自動バックアップスケジューラ
├── controllers/            # HTTPハンドラ（admin/ = 管理API、auth/ = 認証）
├── router/                 # ルーティング・ミドルウェア（認証レート制限）
├── auth/                   # 認証クライアント（x/discord/google/github/indieauth）
├── integrations/paypay/    # PayPay APIクライアント
├── static/                 # 埋め込み静的ファイル（go:embed、static/web=ビルド済みバンドル）
├── web/                    # Vite+Reactソース（src/=エントリ、pages/、components/）
├── activitypub/            # Fediverse連携
├── db/                     # sqlcスキーマ・生成コード
└── data/                   # ランタイムデータ（DB・ログ・archives/、コミット対象外）
```

## 管理画面メニュー構成

テーマ連動の 3 ゾーン構成（Dark `#111B2E` / Light `#FFFFFF`、左 3px アクセントバー＋ネスト 1px ガイド線、下部固定フッターにヘルプ / ログアウト `/cdn-cgi/access/logout` / バージョン）。ヘッダにはテスト配信中の `TEST` バッジと `プレビューを表示` ボタンを表示:

ホーム / **配信**（常時展開: 配信状態・アーカイブ・動画・配信設定[画質/**配信プロトコル**=標準HLS/LL-HLS/外部ソース/WebRTC+統計統合/録画]）/ **コミュニティ**（視聴者・チャット[視聴者統計・チャット管理・**ユーザー管理**・絵文字・チャット設定]・購入・収益[購入管理・コイン設定・決済プロバイダ各種・特商法・FAQ]）/ **管理**（設定[一般・サーバー(RTMPS/SRT/hlsBaseUrl/ストレージ/バックアップ)・ソーシャル・認証・通知]・連携・API[Webhook・アクセストークン・外部アクション・Fediverse]・システム[ハードウェア・ログ]）。旧 Authelia 用 `/admin/login-settings` は削除し、`/admin/config/server` へリダイレクト。

**【重要】管理画面はfile-based routingではない**: 新規ページは `web/pages/admin/*.tsx` を作るだけでは表示されず、**`web/src/routes/admin.tsx` のルートテーブルにimport+`{ path, element }` の登録が必須**（未登録だとナビのリンクが別ページにフォールバックする。config-coins追加時に踏んだ）。

## ビルド・実行・ゲート

```bash
./start.sh                          # 開発起動
./build/web/bundleWeb.sh            # フロントビルド → static/web（go:embed）
go build -o aoitube main.go         # 本番ビルド
./aoitube -version                  # 版とビルドIDを表示して終了（サーバーは起動しない）
./build/deploy.sh                   # ビルド→サーバーへ転送→入れ替え→検証（設定は .deploy.env）
cd web && npm run dev               # フロント開発サーバー（:3000、プロキシ→:8080）

# ゲート（コミット/デプロイ前に全部）
go build ./... && go vet ./... && go test ./...
cd web && npx tsc --noEmit && npx eslint . && npx vitest run && npm run check:i18n && npm run check:bundle
```

- **バージョン更新**: `config/constants.go` の `StaticVersionNumber`
- **新規API**: `router/router.go` で登録、管理APIは `RequireAdminAuth` 必須
- デプロイ・リリース手順は `docs/release.md`、バックアップ・移行は `docs/backup-and-migration.md` 参照
- **デプロイは `build/deploy.sh`**: 設定はリポジトリ直下の `.deploy.env`（gitignore済み。サーバーのアドレスを含むのでコミットしない）。配信中なら中止（`--force`で続行）→ `aoitube.new` を転送しサーバー上で `-version` を実行して動くことを確認 → バックアップ・入れ替え・再起動（30秒応答が無ければ自動で前の版に戻す）→ 古いバックアップ掃除 → 公開URLでHTMLが参照する全バンドルが200か確認。`--skip-checks` でゲート省略、`--skip-web` でフロント再ビルド省略
- **古いHTMLが残っても壊れない2つの仕組み**（CDNがHTMLをキャッシュしていて、デプロイ後にトップが真っ白になった事故への対策）: ①`bundleWeb.sh` は直近14日・最大20MBぶんの**過去ビルドのバンドルを `static/web/assets` に残す**（ハッシュ名なので衝突しない。同じcloneで続けてビルドした場合のみ効く。`AOITUBE_KEEP_OLD_ASSETS_DAYS=0` で無効）②`web/public/asset-recovery.js`（両方のHTMLシェルの `<head>` で最初に読む固定名の素のスクリプト）が、`/assets/` 配下のscript/stylesheetの読み込み失敗と `vite:preloadError` を捕まえ、`?_fresh=…` を付けて**1回だけ**読み直す。テストは `web/tests/assetRecovery.test.ts`。**名前固定のスクリプト（asset-recovery.js・theme-init.js・serviceWorker.js）のブラウザキャッシュは1時間**（`utils.GetCacheDurationSecondsForPath`。`/assets/` 配下のハッシュ付きだけ30日＋`immutable`。以前は `.js`/`.css` 一律30日で、固定名のファイルを変えても届くまで最大30日かかった）
- **2026-12 v0.3.0-beta.7 で追加した設計原則**: ①**ゼロFOUCテーマ初期化＋3択（System/Dark/Light）**: `web/public/theme-init.js` が描画前に `data-theme` を解決し、デザインシステムは **Aoi Azure — Midnight & Sky**（`#0B1120`/`#111B2E`/`#2164CE`/`#7FB5FF`）へ刷新 ②**暗号化SRT & `hlsBaseUrl` 分離**: `core/srt`（AES-256、`9000/udp`）＋ `core/ingest` 世代管理。公開 `/hls/` は専用オリジン `hlsBaseUrl`＋単一ソースCORS（管理者プレビューは同一オリジン維持）。`decorateHlsUrl` には `cachebust` を付けない（`gohlslib` が `#EXT-X-MAP`/`#EXT-X-PART`/`#EXT-X-PRELOAD-HINT` へ転写するため。サーバー側 `sanitizeHLSQuery()` でも除去）③**統一プレイヤー & リアルタイム配信状態**: ステータスバーの同幅 `[ LL-HLS | WebRTC ]` セグメント切替・`PlayerChrome` `⚙` メニュー統一（旧 `ProtocolBadge` 削除）・共通 `playWithFallback`・`playbackReporter.ts`（dynamic import）→ `POST /api/metrics/playback`（15秒履歴ティック＋45秒TTLスナップショット＋1人から健全性判定）④**バンドルゲート**: `npm run check:bundle` が視聴者初期 JS **`<= 175 KB gz`**（antd非混入）を強制 ⑤**セキュリティ**: bcrypt成功キャッシュ・128-bit CSP nonce・`X-XSS-Protection: 0`・FAQ/特商法サーバー側Markdownサニタイズ・`silentMode` 厳密 allowlist（`private, no-store`）
- 合成RTMPテスト入力例: `ffmpeg -re -f lavfi -i testsrc2 ... -f flv rtmp://localhost:1935/live/<streamkey>`（`test/ocTestStream.sh` 参照）

## 機能リファレンス（キー実装と設定キー）

### 配信・録画・アーカイブ
- **LL-HLS**: `core/transcoder/`（`llhls.go`+`llhlsMuxer.go`+`llhlsFfmpeg.go`）。**gohlslib(v2)のLow-Latencyミキサーをレンディション毎に持つ真のLL-HLS**（EXT-X-PART+ブロッキング更新+PRELOAD-HINT）。1本のffmpegが各レンディションをMPEG-TSで吐き→mediacommonでデマックス→gohlslibミキサーへ`WriteH264/WriteMPEG4Audio`（音声PTSは90kHz→サンプルレートclockへ再スケール必須）。ABRマスターは合成（`masterPlaylist`）、**各レンディションに個別音声**（共有音声だとトランスコード映像のライブエッジ遅れでカクつくため）、**全ミキサー共有のPDT**（ソースPTS由来、`ntpForPTS`）、トランスコードは`-force_key_frames source`でパススルーとセグメント境界一致。**メモリ内配信＝ディスクに書かない**（録画/サムネは上記diskMirror併走で供給）。設定 `/admin/config-stream-protocol`
- **WebRTC**: `core/webrtc/sfu.go`+`mediapipeline.go`。専用FFmpegで再エンコード→RTP→Pion。**コーデック**: 映像=constrained-baseline H.264 6Mbps（high profile 1080p60は4コアで実時間エンコードできずA/Vドリフト＝baseline確定）／音声=**ステレオOpus**（Pionはアンサーでオファー側のmono fmtpをエコーするため`sfu.go forceOpusStereo`がアンサーSDPに`stereo=1;sprop-stereo=1`を注入。SFUは`RegisterDefaultCodecs`をやめ必要コーデックだけ明示登録）+ constrained-VBR + FEC(`packet_loss=15`)。**単一UDPポート52000（要FW開放）**。ポートは管理画面「配信プロトコル」の `WebRTCUDPPort`（`StreamProtocolConfig`）またはenv `OWNCAST_WEBRTC_UDP_PORT`（env優先）で変更可、`sfu.go webRTCUDPPort()` が env→datastore→既定で解決。**起動時に一度だけbind**（`GetSFU`）のため変更は再起動後反映（`ReloadConfig`は再bindしない）。RTMPは非ブロッキングtee（`core/webrtcMediaTee.go`）でHLS影響ゼロ。接続失敗時HLS自動フォールバック
- **録画**: `core/recording/recorder.go`。SegmentWrittenフックでライブプレイリストをVODへ増分ミラー。`recording_enabled` / `recording_highest_only`(既定ON=最高画質のみ) / `recording_retention_count` / `recording_store_on_s3`。セッションID=`YYYYMMDD-HHMMSS-<乱数8>`（列挙不能）。5秒未満は自動破棄。**オフラインクリップのセグメント（`-offline-`）は録画除外**（`HandleSegmentWritten`と`HandleVariantPlaylist`両方でスキップ。再接続時に混入するとreplay.mp4が壊れるため）
- **配信中の停止でも録画を失わない**: `main.go` が SIGINT/SIGTERM を受けて `core.Shutdown()`→`FinishSessionForShutdown()` で配信中の録画を確定してから終了する（プレイリストとmanifestだけ同期で書く。remux・サイズ・S3退避は manifest の `pendingMedia` を立てて次回起動へ回す）。起動時は `recording.RecoverInterruptedSessions()`（`core/recording/recovery.go`、**RTMP受付開始より前に呼ぶ**）が、manifestの無いセッション（クラッシュ・kill -9・電源断）をディスク上のセグメントから非公開アーカイブとして復旧（`recovered`）し、`pendingMedia` の残るセッションの後処理をやり直す。5秒未満は削除。セッションID形式（`sessionIDPattern`）に合わないディレクトリには触らない。タイトルと開始時刻は `StartSession` が `session.json` に保存。**復旧したセッションにはサムネ・画質ラベル・チャットリプレイが無い**（確定までメモリにしか無いため）。manifestは一時ファイル+renameで書く。`finalizeSessionMedia` は再実行可能（S3退避済みならサイズを上書きしない）。以前はシグナル処理が無く、デプロイのたびに配信中の録画がmanifest無しで残り、一覧にも出ず掃除もされなかった（2026-07に9件・6.9GB）
- **【重要】LL-HLS(gohlslib)の録画・サムネはディスクミラーで供給**: gohlslibはライブをRAM配信しディスクに書かないため、録画（ディスク上HLSをミラー）とサムネ生成（最新ディスクセグメントからフレーム取得）が両方切れる。対策=**最高画質を`-c copy`でディスクにも書くffmpeg出力を`llhlsFfmpeg.go diskMirrorOutput`が常時併走**（録画トグルに依存しない＝録画OFFでもサムネ動作、`-c copy`で低CPU、`CleanupOldContent`オンライン掃除で有界）。内部file-writerリスナー(`fileWriterReceiverService.go`、書込前に親dirを`MkdirAll`)経由で従来のSegmentWrittenフローを発火→録画・S3退避・replay.mp4まで従来通り。**LL-HLS時はこのミラーをライブストレージ(S3)へ送らない**（`hlsHandler.go`、RAM配信で不要。オフラインクリップは例外で保存）。ライブ検証済み: finalize→replay.mp4→S3(remoteMedia)まで完全動作。**このミラー出力に `-hls_flags append_list` を付けない**（ffmpegが起動時に既存プレイリストを `GET` し、file-writerリスナーは `PUT` 以外に400を返すため、LL-HLS開始のたびに `[http @ ...] HTTP error 400 Bad Request` がエラーログに出ていた。追記は一度も成功せず、先頭に無意味な `#EXT-X-DISCONTINUITY` が入るだけだった。`llhlsFfmpeg_test.go` が検知）
- **アーカイブ**: 確定時にmanifest先行書き→バックグラウンドで remux（`-c copy`→replay.mp4、プレーン`<video>`ネイティブ再生優先。video.js撤去済み）→サイズ記録→S3オフロード（8並列）。**プルーン可能=非公開かつ無制限かつ未購入のみ**（公開/会員/有料/購入実績ありは保護＆保持枠不算入）。3層アクセスは `canViewArchive` が毎リクエスト判定（S3プロキシ経由でも権威維持、Range/206対応）
- **追っかけ再生（ライブDVR）**: 録画が `data/archives/<セッションID>/` に書く**成長中・ENDLISTなしのVODプレイリスト**を `/hls/dvr/` で配信（`controllers/hls.go` の `serveDVR`/`rewriteDVRPlaylist`/`buildDVRMaster`）。プレイリストを`VOD`→**`EVENT`型に書き換え**て「成長しつつ先頭へシーク可能」に。マスターは確定時しか生成されないためオンザフライ合成。**ライブと同一のゲート(`canViewStream`)とトークンdecorateをそのまま再利用**。セグメントは`data/archives/`配下で`CleanupOldContent`の対象外＝全セッションがシーク可能。可用性は `recording.Get().DVRSessionDir()`（録画アクティブ＋セグメント有）→ `status.dvrAvailable`。フロントは**OwncastPlayer内でソース透過切替**（ライブ端=LL-HLS低遅延、シークバーを戻すとDVRソースへ、LIVEボタンで復帰）。PlayerChromeにライブDVRモード（統一シークバー＋LIVEボタン）。**DVRは録画ONの自ホスト配信のみ**（外部ソース時は非提供）
- **外部配信ソース（AWS IVS / IVS互換）**: `models/streamProtocol.go` の `ExternalStreamEnabled`/`ExternalStreamURL`。配信をマネージドサービスへ委譲し、プレイヤーは外部HLS URLを直接再生（自ホストのトランスコードなし）。オンライン判定は `controllers/externalStream.go` のバックグラウンドポーラー（`probeExternalPlaylist`）。この時 `webrtcEnabled=false`・`activeProtocol="external"`・DVR非提供
- **エンコードが追いつかないときの警告**: `core/transcoder/encoderLoad.go`。ライブのffmpegに `-progress pipe:2` を付け、進捗ブロック（`out_time_us`・`frame`）から直近10秒の処理速度（1.0=実時間）を出す。**0.9未満が20秒続くと `fallingBehind`**（開始15秒は判定しない。フレームが1枚も進まない＝配信元が止まっただけの場合は遅れと見なさない）。出力先は3つ: ログの警告（続く間は5分おき）、`/api/admin/status` の `encoder`（`monitored`/`speed`/`fallingBehind`）、管理画面ホームの警告（`admin.pages.home.encoderBehind*`）。視聴者の再生計測に依存しないので、視聴者0人でも出る。オフライン用クリップ（ファイル入力）は対象外で、そのコマンドは従来と1文字も変えていない（コマンド文字列を照合するテストがある）。進捗行は `handleTranscoderMessage` に渡さない（渡すとエラーとしてログに出る）。きっかけは2026-07の事故: 4コアで720p60が実時間に追いつかず、画質と遅延が黙って崩れた
- **チャットセッションスコープ**: 視聴者向け履歴は「最終配信終了時刻より後」のみ（`persistence.go`、datetime()両側正規化）。クライアントはオフライン90秒後に再取得。モデレーション履歴は全件。DBは2時間プルーナー
- **サイレントモード**: 通知全抑止+未認証には offline偽装。**視聴はadmin(Basic)とモデレーターのみ**（ステータス偽装とHLSゲートは同一述語 `canViewSilentStream`）。有効中の `/api/status` は未認証に offline を返すため、外形監視は認証付きで行うこと

### 購入・決済
- 統合フロー: `controllers/payments.go`（`normalizePurchaseItem`・演出固定価格 `models/donation.go effectPrices`・確定ブロードキャスト10秒遅延）。pendingDonations は mutex+TTL+`ClaimPendingDonation` で二重確定防止
- **サーバー側検証**: Stripe=Webhook署名必須+リダイレクトはsession再取得で`paid`確認 / PayPal=API capture再取得+`COMPLETED`+custom_id / PayPay=署名必須+API再確認 / Metamask=オンチェーン検証（EVM/BTC=`controllers/metamaskVerify.go`、Solana=`controllers/solanaVerify.go`。宛先・金額・成功status・ERC20/SPLログ、fail-closed）/ Ko-fi=トークン定数時間比較+tx-ID冪等。金額は常にプロバイダ側の値。上限100万円/回。**tx-hashの形状判定は `isEVMTxHash`/`isBitcoinTxID`/`isSolanaSignature`/`isSupportedTxHash` に一元化**（`MetamaskConfirmDonation`の入口ガードと`verifyMetamaskDonation`のディスパッチが同じ集合を見る＝以前Solana署名が入口で弾かれた地雷の再発防止）
- **基準通貨(base currency)**: 設定キー `base_currency`（既定JPY、`core/data/baseCurrency.go`）。暗号資産のfiat換算・スパチャのティア判定・売上集計の基準。各プロバイダは自前の通貨設定を保持（PayPayはJPY固定）。**金額は最小単位で保存**（ゼロ小数通貨=JPY/KRWは主単位、他はマイナー単位。`models/currency.go IsZeroDecimalCurrency`）。管理は「購入・収益」ページの通貨セレクタ
- **アーカイブPPVの通貨**: manifest価格は**自通貨の最小単位で保存済み**。決済時は事前スケール済み金額+通貨オーバーライドで通す（`payments.go` PreScaledAmount/CurrencyOverride）。**主単位前提で `*100` すると100倍過大請求になるので注意**（過去バグ）
- **PayPay環境分離**: `models/paypay.go` `Sandbox*/Production*`+レガシーfallback付き `GetActive*`。他プロバイダも同パターン（PayPal/Stripe）
- **アーカイブ購入**: `donations.archive_id`+`HasPurchasedArchive`（is_test除外）。チャット非配信・Webhook非発火・公開recentフィードから除外（購入者名保護）。管理の手動付与=provider"manual"金額0
- **コインウォレット（プリペイド・台帳ベース）**: `core/data/wallet.go`。**残高は保存せずappend-only `wallet_ledger` の `SUM(delta)` で導出**（監査可能・前払式支払手段の未使用残高報告に対応）。エントリ種別=`charge`/`bonus`/`spend`/`refund`/`admin_adjust`。**1コイン=基準通貨の最小単位**（JPYなら1コイン=¥1）
  - **チャージ**: `item_type="coin"` の購入を**Stripe/PayPal/PayPay**で通し（`resolveCoinCharge`でログイン必須）、確定時に `creditCoinCharge`→`CreditWalletCharge`（**(provider,payment_id)ユニークindexで冪等**＝webhook/redirect両経路で二重付与なし）。チャット非配信・公開feed除外。ボーナス%は `coin_charge_bonus_percent`。**PayPayは独自エンドポイント**なので `PayPayCreatePayment`/`completePayPayDonation` にも同じ買い手解決・付与を実装済（統合エンドポイントだけ直すと漏れる地雷）
  - **消費**: `POST /api/wallet/spend`（`controllers/walletSpend.go`）で残高からスパチャ/ギフト/**PPV(アーカイブ)**を支払い。`SpendWallet` は**mutex直列化のread-check-writeで過剰引き出し不可**。DB書込失敗時は `RefundWallet` で自動返金。アーカイブは `ArchivePurchase.tsx` に「コインで購入」導線（基準通貨建てのアーカイブのみ提示。外部決済のリダイレクトなしで即時確定）
  - **【重要】決済作成POSTのトークン付与**: `withPaymentAccessToken`(Stripe/PayPal)・`withArchiveAccessToken`(PayPay/アーカイブ)で**必ずaccessTokenを付ける**。付け忘れるとサーバーが買い手を解決できず、コインチャージも有料アーカイブ購入も静かに失敗する（実際に踏んだ）
  - **【重要】会計（二重計上防止）**: **売上はチャージ時に計上**。コイン払いのdonation行は `payment_provider="coin"` を持ち、売上集計3関数（`GetDonationTotal`/`GetMonthlyDonationTotal`/`GetDonationStats`）が定数 `revenueRows`（test除外＋`payment_provider!='coin'`＋`amount>0`）で**除外**。一方 `amount_jpy` は入れるので**サポーターランキングには反映**され、チャットにも通常表示される。`revenueRows` の `amount>0` は**アーカイブ視聴権の手動付与（provider="manual"・¥0）を購入件数/平均/プロバイダ内訳から除外**するため（無料付与は売上ではない。手動スパチャ入力`CreateDonation`は`amount>0`必須なので影響なし）
  - API: `GET /api/wallet`（本人の残高+台帳、`RequireUserAccessToken`）/ `/api/admin/wallet/{stats,user,adjust}`。設定 `coin_wallet_enabled`（既定OFF）。**決済作成POSTには `withPaymentAccessToken` でトークン付与が必須**（コイン・PPVのアカウント紐付けをサーバーが解決するため）
- **画面演出（8種）**: `web/components/ui/ScreenEffects/`。**全てCSS描画**（グラデ/clip-path/SVG mask/box-shadow）。emojiは背景が焼き込まれていて透過されず安っぽいため視覚には使わない（pillの小アイコンのみ例外）。粒子数は**価格ティア順に単調増加**（confetti→…→goldrush）で豪華さが金額と一致
- **暗号資産（EVM）**: マルチチェーン対応。検証は**リクエストの `networkId`（実際に送金したチェーン）**で行う（`metamaskRPCEndpoints`/`evmNativeSymbols`、運営者ウォレットは全EVMチェーン共通）。通貨はチェーンから**サーバー側で導出**（クライアント値は使わない）。伝播/採掘待ちのポーリング（最大~40s）。fiat換算(`amount_jpy`/`fiat_currency`)を記録。VBC(329)はCoinpaprika価格（無料枠60/hのため負のキャッシュ+直近価格フォールバック、`cryptoprice.go`）
- **Solana（SOL + SPLトークン）**: `controllers/solanaVerify.go`。**MetaMaskネイティブ**（`@metamask/connect-solana` の Wallet Standard、`solanaWalletStandard.ts`）を優先。Solflare Snapはoriginブロック(`Invalid origin -32603`)のため旧MetaMask向けフォールバックに降格。**署名戻り値はUint8Array→`base58.encode`必須**（サーバーはbase58で`getTransaction`）。**mainnet CAIP-2は`solana:5eykt4Us…`**（ドキュメント例のdevnet IDは誤り）。検証: `getTransaction`(**commitment=finalized**=EVMの確定数に相当)→`meta.err==null`→**SPL優先**（owner==運営者のtokenBalance差分、**mint許可リスト`solanaSPLMints`＝USDC/USDTのみ**でシンボル確定、未知mintは非クレジット）→なければネイティブSOL(lamports差分)。運営者アドレスは`MetamaskConfig.SolanaAddress`（base58、EVMの`WalletAddress`とは別枠）。**自己送金(source==dest)は手数料しか動かず非クレジット＝正しく拒否**（`solanaIsSelfTransfer`、無料購入防止。フロントも送金前にガード）
- **【重要】Solana RPCはサーバー経由プロキシ**: 公開ノード`api.mainnet-beta.solana.com`は**ブラウザ由来リクエストを403**（サーバーからは200）。フロントは同一オリジンの`/api/solana/rpc`(`controllers/solanaRPC.go`)だけを見る。**メソッド許可リスト必須**（オープンリレー化防止。`getBalance`/`getLatestBlockhash`/`sendTransaction`等のみ、バッチも全件検査）。RPC URLは`MetamaskConfig.SolanaRPCURL`（管理画面。Helius等の**APIキー付きURLもサーバー側に留まる**）で差替え可、空なら公開ノード。検証とプロキシは`solanaRPCEndpoint()`で同一エンドポイントを共有

### 認証・チャット・ガバナンス
- X OAuth2(PKCE)/Discord/Google/GitHub/IndieAuth/Fediverse: `auth/<provider>/`+`controllers/auth/<provider>/`。GitHubのトークンは数値ID使用（loginはリネーム可能）
- `require_twitter_auth` はレガシー名だが「ソーシャル認証必須」の汎用ゲート（公開configは `GetSocialAuthRequired()` と一致させる）
- **遅延登録**: 匿名ユーザーはページ表示では作らず、初回の参加意図（ログイン開始/チャット送信）時に `ensureRegistered`(zustand)で生成。認証必須モードではログインが唯一の入口。オープンチャットモードのみ従来通り即時登録
- **認証ガバナンス（ソフト削除モデル）**: `auth` は**ハード削除せず失効(`revoked_at`/`revoked_reason`)**。ログイン系ルックアップは全て `revoked_at IS NULL`。1プロバイダー1アクティブ不変条件。**ユーザー自身の解除(`unlinked`)はログイン時に自動復活しない**（乗っ取り防止、`revoked_reason`で判別）、システム失効(`overwritten`/merge)のみ自動復活、運営者は手動復活可（`ReactivateAuth`）。ソーシャルのハンドル名を保存（管理画面・本人の連携表示のみ、**チャット名はランダム名のまま**）。購入保持ユーザーは最後のログイン手段の解除をガード
- **監査ログ**: append-only `auth_events`（`auth/audit.go`、link/unlink/reactivate/overwrite/merge/deleted、actor=self/admin）。統合(`MergeUsers`)は**単一トランザクション**（auth/donations/tokens/messages移動+ソース無効化+マーカー、auth_eventsは移動せず相互参照）。`GetUserAuthDetailsForAdmin` はtoken含む（管理のみ）
- 管理: ユーザーデータ画面(`web/pages/admin/chat/user-data.tsx`)で認証履歴・失効履歴表示、モデレーター付与/解除、手動復活、アカウント統合。API: `/api/admin/chat/users/{auth-events,auth/reactivate,merge,setmoderator}`
- WebSocket: onclose登録+送信バッファ（切断中のチャットは再接続後に自動送信）。チャット入力はslateエディタ。接続情報イベントは本人にのみ連携ハンドルを含む
- **チャット接続は1ページ1本**: `ClientConfigStore` が接続を `useRef` で持ち、アクセストークン1つにつき1本だけ開き、アンマウントで閉じる。匿名登録（オープンチャット時）は `registeringRef` で同時実行を1回に絞る。以前は接続をコンポーネント本体の `let` に入れていたため再描画のたびに忘れられ、さらに登録effectが設定オブジェクトの更新で2回走ったので、**初回訪問のたびに匿名ユーザーが2人登録され、接続が2本残り、全メッセージが2回表示されていた**（ソーシャル認証必須の構成では表に出にくい）。**再描画をまたいで保持するもの（接続・タイマー・進行中フラグ）をコンポーネント本体のローカル変数に置かない**

### ストレージ・バックアップ
- `core/storageproviders/archiveS3.go`: ライブS3設定流用（`Enabled`非依存）、`archives/`・`backups/` プレフィックス。`PrefixUsage`/`DeleteRawPrefix`/multipart管理。**バックアップは `UploadBackup` が必ず暗号化して上げる**（`backupCrypto.go`）
- **【重要・セキュリティ】S3 のバケットは非公開にする**: S3 の接続設定は1つで、バックアップ・録画・（有効なら）ライブ配信が同じバケットを使う。2026-11-23 に、本番の R2 バケットへ公開カスタムドメイン（cdn.fiume.co・content.fiume.co）が付いていて、**DB 丸ごとのバックアップ（全秘密情報入り・名前は推測可能・暗号化なし・削除されず280個）が誰でもダウンロードできる状態**だったのを見つけ、ドメインを外した。根本原因は、管理画面が S3 の接続情報を「ライブ配信を S3 から行う」（`Enabled`。公開バケットが前提）を ON にしないと表示も保存もできない作りだったこと。対策: ①S3 のバックアップは必ず暗号化（AES-256-GCM、鍵は S3 シークレットキーから HKDF、ファイルごとに salt/nonce、名前は `.bak.enc`。復元は `OWNCAST_S3_SECRET`、鍵を替える前のものは `OWNCAST_BACKUP_SECRET`）②S3 のバックアップにも保持数を適用（`pruneS3Backups`。対象は `backups/owncast-backup-<日時>.bak(.enc)` だけ、アップロード成功後のみ）③ライブ S3 配信が有効な間は録画を S3 に移さない（`recording.SetOffloadBlocker`。削除は止めない）④管理画面で接続情報とライブ配信を分離し、S3 シークレットキーは GET で `********`。**ライブ S3 配信は公開バケットが前提で、しかも通常 HLS でしか使えない（LL-HLS は常に AoiTube が配信）**。運用者向けの説明（鍵の入れ替え手順を含む）は `docs/backup-and-migration.md`
- 管理API: `/api/admin/storage/usage`（プレフィックス別内訳）・`/cleanup`（livehls=オフライン時のみ/orphan-archives/multipart）。**配信終了60秒後にhls/自動掃除**（ライブセグメントがバケットに無限蓄積するのを防ぐ）
- バックアップ: `core/backup.go`（`backup_enabled`既定ON/24h/保持7=ローカルとS3それぞれ/S3退避オプション=暗号化）。新ノード移行=`OWNCAST_S3_*` env+`-restoreFromS3`（`-restoreDatabase` もバケットから落とした `.bak.enc` を受け付ける）
- 互換性のため内部名は維持: DBファイル `data/owncast.db`、バックアップ接頭辞 `owncast-backup-`、環境変数 `OWNCAST_*`

## セキュリティ対策（詳細は docs/SECURITY.md）

- bcrypt(+SHA-512事前圧縮で72バイト制限回避)、認証レート制限（5回/5分→15分ロック）、`crypto/rand`のstate/PKCE
- **信頼プロキシ検証**（`utils/clientId.go`）: CF-Connecting-IP等は信頼プロキシ経由のみ採用。`OWNCAST_TRUSTED_PROXIES`
- **公開APIの流量制限**（`router/middleware/ratelimit.go`）: クライアント単位のトークンバケット。接続元は上の信頼プロキシ検証を通したIPで、IPv6は/64でまとめる。超過は429+`Retry-After`、OPTIONSは数えない。対象と枠（同時 / 以後1分あたり）: 決済の作成4種 `/api/payments/create`・`/api/paypay/create`・`/api/paypal/create`・`/api/stripe/create`（**4つで共有**、10 / 30）、`/api/metamask/confirm`（5 / 10。1回で最大約40秒ノードをポーリングするため）、`/api/solana/rpc`（60 / 120。運営者のRPC枠を消費するため）。**外部のAPIや有料枠を消費する公開エンドポイントを足すときは `RateLimiter.Wrap` を付ける**（`router/router.go` で登録時に包む）
- 管理APIのシークレットは GET で `********` マスク・マスク値保存時は既存値維持
- HLS/アーカイブ/WebRTCの全メディア要求にサーバー側ゲート（silent/socialAuth/PPV）。パストラバーサル対策・WS Originチェック・JSON body 15MB上限
- 決済のサンドボックス/テストは `is_test` 記録で売上集計から除外

## データベース

- 主要テーブル: `users`（authenticated_at）/ `auth`（type: x, discord, google, github, twitter, fediverse, indieauth）/ `auth_events`（append-only監査ログ）/ `datastore`（key-value設定）/ `messages`（2時間でプルーン）/ `donations` / `wallet_ledger`（append-onlyコイン台帳）
- **donations拡張列**: `item_type`("superchat"/"effect"/"archive"/**"coin"**=チャージ) / `effect_type` / `is_test` / `amount_jpy`（基準通貨換算値、最小単位）/ `fiat_currency`（換算先通貨、空=JPY）/ `archive_id`（後方互換ALTER、生SQLで読み書き=sqlc再生成回避）。**購入行はアーカイブ削除後も永続**（誰が/いつ/いくら/payment_id）。`payment_provider="coin"` はコイン払い＝**売上集計から除外**（チャージ時に計上済み）
- **wallet_ledger**（`core/data/wallet.go`、生SQLの新規テーブル）: `user_id` / `delta`（コイン、正=付与・負=消費）/ `entry_type`（charge/bonus/spend/refund/admin_adjust）/ `paid_amount`+`paid_currency`（チャージで実際に受領したfiat＝発行価額。ボーナスで膨らむ額面と区別して未使用残高報告に使う）/ `provider`+`payment_id`（チャージの冪等キー、**部分ユニークindex**）/ `ref` / `created_at`。**残高は必ず `SUM(delta)` で導出**（数値保存しない）
- **auth拡張列**: `handle`（ソーシャルのハンドル名）/ `revoked_at`（ソフト削除）/ `revoked_reason`（`unlinked`=ユーザー解除は自動復活しない / `overwritten`=システム失効は復活可）。ログイン系ルックアップは全て `revoked_at IS NULL`（後方互換ALTER）
- **【重要】upstream Owncastのdatastore migration 4（パスワードbcrypt化）は適用禁止**（本フォークは独自適用済み、二重ハッシュでログイン不能になる）
- スキーマは upstream と同一（schemaVersion=7）。DB操作の実例は `docs/database-operations.md`

## 開発の教訓・既知の地雷（重要度順）

1. **依存の壊れ物ピン**: `CAFxX/httpcompression` は **v0.0.8固定**（v0.0.9はContent-Typeを落とし全ページがプレーンテキスト化）。正確には、ハンドラがContent-Typeを明示しない応答で、圧縮後のバイト列から種類を推測してしまう（`application/x-gzip`/`application/octet-stream`）。**`router/compression_test.go` がこれを検出する**（本番と同じアダプタ `newCompressionAdapter` を通し、明示/推測/JSON/静的ファイルの各応答でContent-Typeが変わらないことを見る。v0.0.9で実際に失敗することを確認済み）。ピンを外すのは新しい版がこのテストを通ったとき。aws-sdk-go-v2 はR2向けにチェックサム `WhenRequired`
2. **antdはminor更新でもSelect内部DOMを変える**（`.ant-select-input`が外枠→内側inputに変化した前例）。テーマ上書きは新旧クラス併記+**スクリーンショット検証必須**（computed styleが正常でも視覚は壊れうる）
3. **プレイヤーはvideo.js撤去済み・全てプレーン`<video>`+共通YouTube風UI**: 3プレイヤー（ライブLL-HLS=`OwncastPlayer`、ライブWebRTC=`WebRTCPlayer`、VOD=`VodPlayer`）は**プレーン`<video>`＋共有オーバーレイ`PlayerChrome`**（自作のシークバー/音量/設定メニュー/全画面/自動フェード）で統一。エンジンはライブHLS/VOD-HLS=**hls.js**、VOD-MP4=ネイティブ、WebRTC=`srcObject`。**video.jsは廃止（依存も削除）**：外部MediaSource/MediaStreamを追跡できずスピナー固着したため。教訓: ①hls.jsのトークンは`xhrSetup`でURL decorate（`/hls/`と`/api/archives/`のみ、外部CDNには付けない）②`<img>`/plain fetchはURL構築時に`withAccessToken`③メディアシーケンス後退クラッシュ回避にffmpeg `-start_number <epoch>` 単調増加は継続 ④コンテナは3つとも厳密16:9（`--player-container-height`から幅上限化。固定高さ+aspect-ratio併用は縦長化して黒帯が出る）⑤設定メニューは項目1種なら歯車で直接リスト展開（中間メニュー省略で1クリック）
4. **自動再生は「音あり」にできない**: ブラウザはユーザー操作前の**unmuted autoplayをブロック**する。音ありで`play()`を試し、拒否されたら**ミュートで自動再生にフォールバック**し「タップして音声をON」を出すのが唯一の解（`OwncastPlayer.attemptPlay`）。ミュートフォールバックを外すと**配信中にトップページを開いても再生が始まらない**（過去バグ）。またポスターの▶とPlayerChromeの中央再生ボタンが同時に出ないよう、**PlayerChromeは`started`後のみマウント**する
5. **管理画面の新規ページは `web/src/routes/admin.tsx` への登録が必須**（file-based routingではない）。未登録だとナビのリンクが別ページに落ちる
6. **画面演出にemojiを使わない**: 🎆/🎇/💰 などの絵文字はグリフに**背景（夜空など）が焼き込まれており透過されない**（映像の上で暗い四角に見える）。全パーティクルはCSS描画（グラデ/clip-path/SVG mask/box-shadow）にする
7. **暗号資産チェーン追加時の3つの分散地雷**（Solana追加で全部踏んだ）: ①**tx-hash/アドレスの形状判定が複数箇所に分散**していると齟齬る（`MetamaskConfirmDonation`の入口ガードと`verifyMetamaskDonation`のディスパッチ＝別々に持っていてSolana署名が入口で400になった）→判定関数に一元化。②**公開RPCはブラウザを403**（サーバーは200）→同一オリジンのメソッド許可リスト付きプロキシ必須。③**ウォレットが返す署名の型**（Wallet StandardはUint8Array）と**サーバー検証が期待する形式**（base58文字列）の食い違い→正規化必須。加えてEVMとSolana/BTCで**アドレス形式・送金先設定を別枠**に（EVMの`0x`をSolana宛先に流用すると`PublicKey`が例外）
8. **ViteはNode globalを自動polyfillしない**（Next.js/webpackはしていた）: `global`は`vite.config.ts`の`define`で代替できるが、**`Buffer`は実行時オブジェクトなので`define`不可**→`buffer`パッケージ+`src/polyfills.ts`を視聴者エントリの**最初のimport**で`globalThis.Buffer`に設定（bitcoinjs-lib/@solana/web3.jsが評価時に使う。BTC選択で`Buffer is not defined`を踏んだ）。CSPを壊さないためインラインscriptではなくモジュールimportで
9. **ウォレットのRPCエラーは`Error`でなく`{code,message}`のプレーンオブジェクト**→`error instanceof Error ? error.message : 汎用文言`だと真の原因を握り潰す（MetaMaskの`Invalid origin -32603`が「エラーが発生しました」に化けた）。`describeWalletError()`で`{code,message}`を拾う
10. **独自エンドポイントを持つ決済プロバイダは統合フローの改修から漏れる**: コイン対応で統合`CreatePayment`（Stripe/PayPal）だけ直しPayPayを忘れた。**PayPay/Metamask/Ko-fiは各自のcreate/completeを持つ**ので、購入種別を増やすときは全経路に手を入れる
11. **検証哲学**: HTTP 200チェックはJS実行エラーを検出できない（SPA変更後は実ブラウザ必須）。ビルド/テスト全緑でもレスポンスヘッダ破壊は検出不能（実HTTPで確認）。minifiedで原因不明のReactエラーは**vite devサーバーで実名特定**。**「動かない」報告は決済ログとオンチェーン実データを突き合わせる**（自己送金＝source==destでSOLが実質動いていない、を実tx解析で特定した）
12. **切断/接続のステートパスに同期ネットワークI/Oを置かない**（配信終了処理内の同期S3オフロードが全ストリームをデッドロックさせた前例。必ずバックグラウンド化）
13. **CSS**: グローバルbox-sizingリセット無し（width:100%+paddingは静かにあふれる）。`.parent > div` 汎用子セレクタがあるコンテナへの名前付き子追加は詳細度確認。ポータル内antdはConfigProviderが効かない→パネルトークンで明示テーマ
14. **i18n**: 5カタログ完全一致が `npm run check:i18n` で強制（タブインデント、`JSON.stringify(j,null,'\t')+'\n'`）。ユーザー向け文字列は必ず全5カタログ
15. **ffmpeg 5.1.6は `init-%v.mp4` の%vを未展開のまま出力するバグがある**（5.1.8で修正）→該当環境ではLL-HLSブラウザ再生不可。クラシックHLSに切替えるかffmpegを更新
16. **ブラウザのWebアプリマニフェスト取得は同一オリジンでもcredentials省略**→Basic認証等の配下では `crossorigin="use-credentials"` 必須
17. **X APIはFreeプランで `users/me` 不可**（Sign in with Xが403 client-not-enrolled）→Pay Per Useプラン以上が必要
18. S3系ダッシュボードの使用量表示は削除反映にラグがある場合がある（実態確認は ListObjects ベースの `/api/admin/storage/usage` で）
19. **DBトランザクション保持中に `data.Get*`/`data.Set*` を呼ばない**: SQLiteは `SetMaxOpenConns(1)`。txが唯一のコネクションを握った状態でdatastoreの**キャッシュミス**読みが走ると自分自身を待って**サーバー全体が永久デッドロック**（`GetChatHistory`内の`GetLastDisconnectTime`で実際に発生）。本番はキーが起動時プリキャッシュされ隠れていたが、**一度も配信終了していない新規インスタンスでは視聴者のページ表示だけで全API停止**。datastore読みはtxを開く**前**に済ませる
20. **視聴ページの初回バンドルを太らせない**（初回のJS転送量を 1,030KB→461KB に減らした境界。静的importを1つ足すだけで遅延が黙って無効になるので、ビルド時の `INEFFECTIVE_DYNAMIC_IMPORT` 警告を見る）: ①**hls.js** は `utils/loadHls.ts` 経由の動的importのみ（プレイヤーがHLSを再生し始めた時に取得。`import Hls from 'hls.js'` は型だけ `import type`）②**翻訳カタログ**は日本語だけ同梱し、他は `i18n/index.ts` の `loadCatalog` が使用時に取得。**言語切替は必ず `changeLanguage()`**（`i18n.changeLanguage` を直接呼ぶとカタログ未取得のまま切り替わる）。両エントリは `i18nReady` を待ってから描画（3秒で打ち切り、その間は日本語で表示）③**トップ以外のページ**は `src/routes/viewer.tsx` で `dynamic()`（埋め込みチャットのページを静的importしていたせいで、チャット一式と購入フォームが全員の初回に入っていた）④**購入フォーム**は `ChatTextField` が初回オープン時にマウントする（bitcoinjs-lib等を含む。設定取得のAPI呼び出しも開くまで走らない）。モデレーション詳細・モバイルのチャットモーダルも `dynamic()` ⑤**antd**: 本番ビルドでは `web/vite-plugins/antdDeepImports.ts` が `import { X } from 'antd'` を部品単位（`antd/es/x`）に書き換える。barrel経由だと、管理画面やモーダルしか使わない部品（Table/Tree/Form…）まで視聴側の初回に入る（1.1MB→0.42MB）。**`import('antd')` の動的importは残り全部品を引くので `import('antd/es/tabs')` のように部品を指定する**。antdの入口ファイルの形が変わるとプラグインがビルドを止める（`web/tests/antdDeepImports.test.ts` も検知する）
