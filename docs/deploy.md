# デプロイ

ホスティングは Firebase Hosting（プロジェクト `dispersive-lab`、https://dispersive-lab.web.app ）。設定は `firebase.json` と `.firebaserc`。

## 手元からのデプロイ

Firebase CLI にログイン済みのアカウントで実行する。

```sh
npm run build
firebase deploy --only hosting
```

PR の確認用に一時的な URL を作るとき（7 日で消える）:

```sh
npm run build
firebase hosting:channel:deploy pr-<番号> --expires 7d
```

## GitHub Actions からの自動デプロイ

2026-11-23 に導入した（ユーザーの承認済み）。2026-12-04 に、認証をサービスアカウントの鍵（JSON）から Workload Identity 連携に移した（ユーザーの承認済み）。

| ワークフロー | きっかけ | 内容 |
| --- | --- | --- |
| `.github/workflows/ci.yml` | PR・main への push | `npm ci` → 型チェック → テスト → 事前計算 → ビルド |
| `.github/workflows/preview.yml` | PR | ビルドしてプレビューチャンネル `pr-<番号>`（7 日で消える）にデプロイし、URL を PR にコメントする（同じ PR の 2 回目からは同じコメントを書き換える）。フォークからの PR では動かない（OIDC のトークンが出ないため） |
| `.github/workflows/deploy.yml` | main への push（PR のマージ） | テスト・事前計算・ビルドのあと本番（`live` チャンネル）にデプロイ |

デプロイは Firebase CLI（`npx firebase-tools@<版>`。版はワークフローに固定）で行う。CLI は、先に `google-github-actions/auth` が置いた資格情報（ADC）をそのまま使う。以前使っていた `FirebaseExtended/action-hosting-deploy` は、サービスアカウントの鍵（JSON）が必須の入力で鍵なしでは使えないので、2026-12-04 にやめた。

### 認証（Workload Identity 連携。鍵は持たない）

GitHub Actions が発行する OIDC のトークンを、Google Cloud の短時間のアクセストークンに交換する。漏れて困る長期の鍵は、GitHub のシークレットにも手元にも無い。

- ワークフローに `permissions: id-token: write` を付け、`google-github-actions/auth` に `workload_identity_provider` と `service_account` を渡す。
- Workload Identity プール: `github`（プロジェクト `dispersive-lab`。プロジェクト番号 282451486766）。
- プロバイダ: `dispersive-lab`（OIDC。発行者 `https://token.actions.githubusercontent.com`）。受け入れる条件は `assertion.repository_id == '1468066094' && assertion.repository_owner_id == '71954432'`（このリポジトリ `yamayo-c/dispersive-lab` だけ）。名前ではなく ID で絞っているので、リポジトリやアカウントが消えて同じ名前で作り直されても通らない。
- サービスアカウント: `github-deploy@dispersive-lab.iam.gserviceaccount.com`。プールの `attribute.repository_id/1468066094` に `roles/iam.workloadIdentityUser` を与えていて、このリポジトリのワークフローだけがこのサービスアカウントとして動ける。
- サービスアカウントのロール: `roles/firebasehosting.admin`（Hosting へのデプロイとプレビューチャンネルの作成）。事前計算のために、`roles/run.developer`（ジョブの作成・実行）、ジョブ用サービスアカウントへの `roles/iam.serviceAccountUser`、バケットへの `roles/storage.objectViewer`（結果の取得）。
- サービスアカウントの鍵は無い。2026-12-04 に、それまでの鍵と GitHub のシークレット `FIREBASE_SERVICE_ACCOUNT_DISPERSIVE_LAB` を消した。鍵を作り直さない。

外部のアクション（`google-github-actions/auth`・`google-github-actions/setup-gcloud`）は、タグではなくコミットの SHA で指定している（行末のコメントが版）。リポジトリの Actions の許可の一覧も、GitHub 製のほかはこの SHA だけを許す。タグが書き換えられても、別のコードが OIDC のトークンを受け取らないようにするため。

版を上げるときは、許可の一覧に新しい SHA を足してから PR を出し、マージして本番へのデプロイが通ったら古い SHA を外す（PR の間は main が古い SHA を使うので、両方が要る）。

```sh
# タグの指すコミット（.object.type が tag なら、git/tags/<sha> の .object.sha が中身のコミット）
GH_TOKEN=$(gh auth token --user yamayo-c) gh api repos/google-github-actions/auth/git/ref/tags/v3.0.0 --jq .object
# 今の許可の一覧と、書き換え
GH_TOKEN=$(gh auth token --user yamayo-c) gh api repos/yamayo-c/dispersive-lab/actions/permissions/selected-actions
GH_TOKEN=$(gh auth token --user yamayo-c) gh api -X PUT repos/yamayo-c/dispersive-lab/actions/permissions/selected-actions --input - <<'EOF'
{"github_owned_allowed": true, "verified_allowed": false,
 "patterns_allowed": ["google-github-actions/auth@<SHA>", "google-github-actions/setup-gcloud@<SHA>"]}
EOF
```

### 作ったときの手順

```sh
# gcloud は uv の Python を指定して動かす（そのままでは Microsoft Store のエイリアスに解決されて動かない）
export CLOUDSDK_PYTHON=$(uv python find)
P=dispersive-lab; N=282451486766; SA=github-deploy@$P.iam.gserviceaccount.com
# リポジトリとオーナーの ID: GH_TOKEN=$(gh auth token --user yamayo-c) gh api repos/yamayo-c/dispersive-lab --jq '.id, .owner.id'
gcloud iam service-accounts create github-deploy --project $P --display-name "GitHub Actions deploy"
gcloud projects add-iam-policy-binding $P --member serviceAccount:$SA --role roles/firebasehosting.admin --condition=None
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project $P
gcloud iam workload-identity-pools create github --project $P --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc dispersive-lab --project $P --location global --workload-identity-pool github \
  --display-name "yamayo-c/dispersive-lab" --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.event_name=assertion.event_name" \
  --attribute-condition "assertion.repository_id == '1468066094' && assertion.repository_owner_id == '71954432'"
gcloud iam service-accounts add-iam-policy-binding $SA --project $P --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/github/attribute.repository_id/1468066094"
```

鍵が残っていないことは `gcloud iam service-accounts keys list --iam-account $SA --managed-by=user` で確かめられる（何も出ない）。

## キャッシュ（Cache-Control）

`firebase.json` の `headers` で決めている（2026-11-27）。既定のままだと HTML にも `max-age=3600` が付き、デプロイのあと最大 1 時間は古い HTML が出る。古い HTML はデプロイで消えた古い `/_astro/` の JS を読みに行くので、シミュレーションが動かなくなるおそれがある。

| 対象 | Cache-Control | 理由 |
| --- | --- | --- |
| 既定（HTML、拡張子なしのページ、`sitemap*.xml`、`robots.txt`、`/precomputed/**`、`favicon.svg` など） | `no-cache` | 毎回 ETag で新しい版か確かめる（変わっていなければ 304 で中身は送らない） |
| `/_astro/**` | `public, max-age=31536000, immutable` | ファイル名に中身のハッシュが入る |
| `/spacetime/**`（時空図の PNG） | `public, max-age=31536000, immutable` | URL に中身から作った版の印 `?v=` を付けている（`src/viz/thumbnails.ts` の `thumbnailUrl`・`heroUrl`）。印のない URL を書かないことを `src/viz/urls.test.ts` が確かめる |

`headers` は先に `**` で既定を決め、あとの規則で上書きしている。規則を足したら、プレビューで `curl -sI <URL>` を実行して `Cache-Control` を確かめる。

## 事前計算（Cloud Run Jobs）

2026-11-23 に導入した（ユーザーの承認済み）。プロジェクトは Blaze プランで、請求先アカウントは Google Developer Program のクレジットが入るもの。使い方は [adding-a-phenomenon.md](adding-a-phenomenon.md) の「ブラウザで間に合わない計算」。

- ジョブ: `precompute`（`asia-northeast1`）。定義は `scripts/precompute.ts` の中にあり、計算が要るときに `sync` が作り直す（イメージは `.node-version` の Node）。公開リポジトリから指定のコミットを取ってきて `run` を呼ぶ。
- バケット: `gs://dispersive-lab-precomputed`（非公開）。`data/<slug>/<ハッシュ>/` に結果、`done/<slug>/<ハッシュ>/<タスク番号>` に完了の印。ジョブはバケットを `/out` にマウントして書き、完了の印があるタスクは計算しない。
- ジョブ用サービスアカウント: `precompute-job@dispersive-lab.iam.gserviceaccount.com`。ロールはバケットへの `roles/storage.objectAdmin` だけ。
- 予算: クレジットを差し引いた費用で月 1,000 円（50%・90%・100% で請求先アカウントの管理者にメール）。

作ったときの手順:

```sh
export CLOUDSDK_PYTHON=$(uv python find)
P=dispersive-lab; B=dispersive-lab-precomputed
JOB=precompute-job@$P.iam.gserviceaccount.com; GH=github-deploy@$P.iam.gserviceaccount.com
gcloud services enable run.googleapis.com billingbudgets.googleapis.com cloudbilling.googleapis.com --project $P
gcloud storage buckets create gs://$B --project $P --location asia-northeast1 --uniform-bucket-level-access --public-access-prevention
gcloud iam service-accounts create precompute-job --project $P
gcloud storage buckets add-iam-policy-binding gs://$B --member serviceAccount:$JOB --role roles/storage.objectAdmin
gcloud storage buckets add-iam-policy-binding gs://$B --member serviceAccount:$GH --role roles/storage.objectViewer
gcloud projects add-iam-policy-binding $P --member serviceAccount:$GH --role roles/run.developer --condition=None
gcloud iam service-accounts add-iam-policy-binding $JOB --project $P --member serviceAccount:$GH --role roles/iam.serviceAccountUser
gcloud billing budgets create --billing-project=$P --billing-account=<請求先アカウントの ID> --display-name="dispersive-lab（クレジット差し引き後）" \
  --budget-amount=1000JPY --filter-projects=projects/$P --credit-types-treatment=include-all-credits \
  --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
```

## アクセス解析（Google Analytics）

2026-11-26 に導入した（ユーザーの承認済み）。

- Firebase プロジェクトと連携した GA4 プロパティ `dispersive-lab`（プロパティ ID 565929643）。GA アカウントは新しく作った `dispersive-lab`（ID 417471914）。地域は日本、データ共有の任意項目はすべてオフ。
- データストリームは Web アプリ `1:282451486766:web:1461d29176cbc4b53c17bf` のもの（ストリーム ID 16420903686、測定 ID `G-LLWNTH01RM`）。
- タグは Firebase JS SDK を使わず、gtag.js を `src/layouts/BaseLayout.astro` に直接埋め込んでいる。送るのは本番のホスト（`dispersive-lab.web.app`・`dispersive-lab.firebaseapp.com`）で開いたときだけで、localhost とプレビューチャンネル（`dispersive-lab--pr-…web.app`）では gtag.js を読み込まない（プレビューも本番ビルドなので、実行時に `location.hostname` で判定する）。
- シミュレーションのパラメータは URL のクエリに入るので、`page_view` の `page_location` にもクエリが入る（想定どおり）。
- GA の規約で Cookie による計測をサイト上で知らせる必要があるので、プライバシーのページ `src/pages/privacy.astro`（`/privacy/`）を置き、全ページのフッターからリンクしている。
- データの保持期間: 2026-11-26 に（ユーザーの承認済み）、GA の管理画面（プロパティ `dispersive-lab` → データの収集と修正 → データの保持）でイベントデータを 2 か月（既定）から 14 か月に延ばした。ユーザーデータは既定の 14 か月、「新しいユーザー アクティビティのたびにリセット」はオンのまま。
  - 保持期間が効くのは探索レポートとユーザー単位のデータだけで、標準のレポートには影響しない。あとから延ばしても過去のデータは戻らないので、クエリに入るシミュレーションのパラメータを探索レポートで 1 年分見比べられるよう、早めに延ばした。

## 検索（Google Search Console）

2026-11-26 に導入した（ユーザーの承認済み）。どの現象や方程式の名前で検索されて読者が来ているかを、題材選びに活かすため。

- プロパティは URL プレフィックスの `https://dispersive-lab.web.app/`。
- 所有権は HTML ファイルで確認している（本番の `/google68763e476baafb50.html`）。**このファイルと下の rewrite を消すと確認が外れるので消さない。** GA タグでの確認は、gtag を本番のホストだけで動的に読み込む形（上の「アクセス解析」）で標準のスニペットではないため使っていない。
  - Search Console はリダイレクトを嫌うので、`.html` 付きの URL がリダイレクトなしで 200 を返す必要がある。ところが `firebase.json` の `cleanUrls: true`・`trailingSlash: true` のもとでは、`public/` 直下に置いた `google68763e476baafb50.html` は `/google68763e476baafb50/` へ 301 される（2026-11-26 にプレビューチャンネルで確認）。
  - そのためファイルの実体は `public/search-console/google68763e476baafb50.html` に置き、`firebase.json` の `rewrites` で `/google68763e476baafb50.html` をそこへ当てている（同じ名前のファイルが直下に無いので cleanUrls のリダイレクトがかからず、rewrite で 200 になる）。
- サイトマップは `@astrojs/sitemap`（`astro.config.mjs` の `integrations`）がビルド時に `dist/sitemap-index.xml` と `dist/sitemap-0.xml` を生成する。全ページが入るので、ページを足しても手作業は要らない。Search Console には `https://dispersive-lab.web.app/sitemap-index.xml` を送信済み。
- `public/robots.txt` は全許可で、サイトマップの場所を書いている。

## 読者が文章で実験を頼む機能（凍結中）

2026-11-23 に PR #9・#10 で入れ、同日に PR #14 でサイトから外した（コードは削除）。戻すときは、PR #14 を revert し、Firebase AI Logic の API（`firebasevertexai.googleapis.com`）を有効にし、新しいブラウザ用 API キーを作って（使える API を App Check と AI Logic に、リファラーを本番と localhost に制限）`src/lib/firebaseConfig.ts` の `apiKey` を差し替える（旧キーは漏えいの検出を受けて 2026-11-23 に削除した。App Check・reCAPTCHA キー・サーバー側テンプレート `experiment-request`・テンプレート専用モード・クォータは残してある）。費用の上限（CLAUDE.md の月 $10 以内）は、戻す PR で 1 日の回数上限を決めて計算し直す。
