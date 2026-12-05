# dispersive-lab

非線形分散型方程式の数値実験を見せる静的サイト。概要は README.md。

## 決まっている方針

- Astro + React（シミュレーション部分だけ React の island）。解説は MDX + KaTeX。1つの現象 = 1ページ = 1フォルダ。
- solver は TypeScript（Float64Array、倍精度）。ブラウザでは Web Worker で動かす。同じコードを Node で動かして CI の数値検証に使う（検証用に別言語の実装を持たない）。ブラウザで間に合わない計算は、同じコードを Cloud Run Jobs で事前に計算する（[docs/adding-a-phenomenon.md](docs/adding-a-phenomenon.md) の「ブラウザで間に合わない計算」）。
- ホスティングは Firebase Hosting。main へのマージで本番に、PR ではプレビューチャンネルにデプロイする。
- AI を数学的な主張の出どころにしない。ページに載る主張は、solver の計算と検証テスト、または出典に基づくものだけ。
- AI は計算の入口と周辺に使う。結果を言うのは solver。いま AI を呼ぶ仕組みはない（読者が文章で実験を頼む機能は凍結中。[docs/deploy.md](docs/deploy.md) の「読者が文章で実験を頼む機能（凍結中）」）。
- AI の費用は月 $10 以内にする。AI を呼ぶ仕組みを入れる・戻すときは、その時点で 1 日の回数上限を決めて費用を固定する。
- ライセンス: コードは MIT（`LICENSE`）、解説の本文（`index.mdx`）は CC BY 4.0（`LICENSE-CONTENT`）。他者の図や文章を転載しない（引用は出典を明記する範囲にとどめる）。
- README.md は公開リポジトリの読者向け。運用の手順（Notion・エージェント・公開後レビュー）は CLAUDE.md と docs に書き、README には書かない。

## 公開後レビュー

- CI（ジョブ `check`: 型チェック・数値検証を含むテスト・ビルド）が通った PR は自動でマージして公開する。ユーザーのレビューは公開 **後** に行い、問題があれば取り下げる。
  - main はブランチ保護で `check`・`vocabulary`・`owner-approval` の成功を必須にしている（レビュー必須・最新の main の取り込み必須は付けない。管理者は対象外）。リポジトリは auto-merge を許可し、マージ後にブランチを自動で消す。
  - PR を出したら `gh pr merge <番号> --auto --merge` で自動マージを設定する。
  - クラウドでは gh の GraphQL が 403 になり、`gh pr create`・`gh pr list`・`gh pr merge --auto` が止まることがある。そのときは `gh api`（REST）で PR を作り、自動マージは `gh api -X PUT repos/yamayo-c/dispersive-lab/pulls/<番号>/ccr/auto_merge -f merge_method=merge` で設定する。応答が `"enabled":true` なら、必須チェックがすべて通ったときにマージされる。
  - これも設定できなかったときだけ手でマージする。そのときは必須チェック（`check`・`vocabulary`・`owner-approval`）がすべて成功したのを確かめてからマージする（管理者の権限ではブランチ保護を飛び越えてマージできてしまうので、確認を省かない）。
- 例外: 分類の語彙（`src/site/taxonomy.ts`。frontmatter の `equations`・`tags` に書ける語）を変える PR は、編集担当（エージェント）のレビューを通してからマージする。必須チェック `vocabulary`（`.github/workflows/vocabulary.yml`）が、ラベル `vocabulary-approved` が付くまで失敗する。基準と手順は [docs/adding-a-phenomenon.md](docs/adding-a-phenomenon.md) の「分類の語彙」。
- 例外: エージェントの手順（`docs/agents/`）と CI・GitHub の設定（`.github/`）を変える PR は、オーナー（ユーザー）の承認を通してからマージする。必須チェック `owner-approval`（`.github/workflows/owner-approval.yml`）が、ラベル `owner-approved` が付くまで失敗する。エージェントはこのラベルを付け外ししない。注意を促す仕組みで、同じアカウントの権限で動くエージェントを技術的には止められない（[docs/agents/README.md](docs/agents/README.md)）。
- 査読の状態（ユーザーが数学的に確かめたか）は Notion の題材データベースのステータス（公開（未査読）／公開済み）だけで管理し、サイトには出さない。frontmatter にも項目を持たないので、「公開済み」になってもサイト側の PR は要らない。
- arXiv などの preprint も題材にする。preprint に基づくページは frontmatter の `preprint: { arxiv, version }` で「査読前の preprint に基づく」旨と arXiv へのリンクを出す。
- 取り下げはページのフォルダごと削除する PR。書き方と手順は [docs/adding-a-phenomenon.md](docs/adding-a-phenomenon.md) の「公開後レビュー」。

## 数値検証

数値の不具合を「現象」として載せないことを最優先にする。各ページの検証テストには、次のどれかを必ず含める。

- 保存量（質量・エネルギーなど）のずれが閾値以内
- 解像度・時間刻みを半分にしても結論（散乱・爆発・ソリトンの個数など）が変わらない
- 厳密解との一致

- 検証テストの書き方と必須条件の詳細は [docs/adding-a-phenomenon.md](docs/adding-a-phenomenon.md)。テスト名の先頭に `[保存量]`・`[収束]`・`[厳密解]` の付箋を付け、`index.mdx` の `verification` と対応させる（`tests/conventions.test.ts` が確かめる）。

## 構成

- `src/solvers/` — FFT と方程式ごとの時間発展（周期境界 1 次元の Strang 分割 split-step Fourier: `i u_t + α u_xx + κ|u|^{2σ}u = 0`（σ は省略時 1。設定の `stopAt` で max|u| が閾値に達したら打ち切る）。3 次元球対称の立方 NLS を v = r u の奇関数延長で解く `radial.ts`（基底状態 Q と適応的な時間刻みを含む）、KdV `u_t + 6uu_x + u_xxx = 0` を擬スペクトル法 + 積分因子 RK4 で解く `kdv.ts`、分散関係 ω(k) をもつ線形の方程式（線形 Schrödinger・Airy・Klein–Gordon の正の枝・移流など）を Fourier 乗数 e^{−iω(k)t} で厳密に解く `linear.ts`、sine-Gordon `u_tt − u_xx + sin u = 0` を Fourier スペクトル法 + 4 次の Yoshida 合成の分割法（線形 Klein–Gordon の厳密な流れと sin の項）で解き、キンクの巻き数を直線を引いて周期化する `sineGordon.ts`、その分割法の共通部分と立方 NLKG `u_tt − u_xx + u = λu³`・線形 Klein–Gordon の厳密な解（Fourier 乗数）を持つ `kleinGordon.ts`）。
- `src/lib/` — 保存量（`conserved.ts`）、厳密解（`exact.ts`）、ノルム（`norms.ts`）、`sim.ts` の型と共通処理（`simulation.ts`）、`index.mdx` の frontmatter のスキーマ（`frontmatter.ts`。`content.config.ts` とテストが共用）、事前計算の型（`precompute.ts`）。
- `src/components/` — React の可視化部品と、一覧の検証の種類と件数の印（`Checks.astro`）。パラメータは URL のクエリに保存する。
  - `Simulation.tsx` が island のベンチ（ステージ + 操作のレール + その下のずれのグラフと読み出しの台）。再生の速さ、1 コマ送り、キーボード操作（Space・→）、位相の色の切り替え（既定は切。|u| の単色）、PNG・CSV の保存（`exportFrame.ts`）を持つ。レールは使う頻度の順（再生 → 速さ → やってみる → パラメータ → 表示と保存（たためる。広い画面では開いておく））。60rem 以下では縦に積み、ステージと再生の列を画面の上に留める（sticky。ステージの高さは `--stage-h` に書く。高さ 30rem 未満では留めない）。「やってみる」を押して線グラフが画面の外なら、ステージまでスクロールする。
  - `FieldPlot.tsx` が線グラフと |u| の下の塗り。`PlanePlot.tsx` は 2 次元の計算（`nls2d`）のときだけ線グラフの上に出す平面 (x, y) の図（xRange の正方形を一辺 160 点以下に間引いて Worker から受け取る。点線が線グラフと時空図の断面 y = 0）。`SpacetimeStrip.tsx` は再生中に積み上がる時空図の帯で、クリック・ドラッグ・↑↓ で計算済みの時刻へ戻れる。戻るときのコマは `frameHistory.ts` が間引いて持つ（上限 32 MB）。`DriftChart.tsx` は保存量のずれと厳密解との誤差を対数目盛りで描く。
  - `sim.worker.ts` が Web Worker での計算。`PhaseDiagram.tsx` が散乱と爆発の相図。`NlkgPhasePlot.astro` は立方 NLKG のページの位相のずれの図（ビルド時に solver で計算した静止画の SVG）。
- `src/site/` — 一覧の絞り込み（方程式は OR、タグは AND。状態は `?eq=…&tag=…`）と関連ページ（同じ方程式 2 点・同じタグ 1 点）の規則（`filter.ts`）と、道筋（段階 `level` 0〜3 と前提 `requires`。規則・この先・入口（前提なし）・段階順（段階 → 同じ段階の中で前提が先）・図の列（段階 0 は線形／非線形の段に分けない）。`pathway.ts`。DOM と zod に触れない）と、トップの一覧の並べ方（段階順／新しい順。`?sort=new` と localStorage）と新着（新しい順に 3 件、3 件目と同じ日は含める、30 日より前は外す。日本時間）の規則（`listing.ts`）。トップの `<script>` と `PhenomenonLayout.astro` が使う。`taxonomy.ts` は `equations`・`tags` の語彙（スキーマは `src/lib/frontmatter.ts` がここから読む。語彙を足すだけで事前計算のハッシュが変わらないよう、`src/lib` に置かない）。`pageSchema.ts` は frontmatter のスキーマ全体（`src/lib/frontmatter.ts` + `level`・`requires`。`src/lib` を変えると事前計算のハッシュが変わるので、道筋の項目はここで足す）。
- `src/viz/` — 見た目のための計算（solver の結果を並べて色にするだけで、計算の中身には触れない）: カラーマップ（`colormap.ts`。sequential と、複素数の位相を見せる domain coloring（明るさ = |u|、色 = 等輝度の色相環で arg u）。トップの図・サムネイル・現象ページのベンチの既定は |u| の sequential。domain coloring はベンチで読み手が「位相 arg u を色で表示」を入れたときだけ使う）、時空図のラスタ（`spacetime.ts`・`runSpacetime.ts`）、一覧のサムネイルとトップの図の静止画をビルド時に作る処理（`thumbnails.ts`・`png.ts`。`src/pages/spacetime/` が `/spacetime/<slug>.png` を出す）。事前計算のハッシュ（`scripts/precompute.ts`）は `src/lib`・`src/solvers` を含むので、見た目だけのコードは `src/lib` に置かず、ここに置く（置くと Cloud Run の再計算が走る）。
- `src/hero/` — トップの図「広がる／まとまる」。focusing 立方 NLS に A e^{−x²/2} を置き振幅だけを動かす。`sim.ts`（設定と、画面の文の主張に使う数値）・`run.ts`（Worker `src/components/hero.worker.ts`・ビルド時の静止画・テストが共用する計算）・`view.ts`（横長と縦長の範囲）・`verify.test.ts`（小振幅で max|u| の傾き −1/2、大振幅で中心に残る、保存量、収束）。表示は `src/components/HeroSpread.tsx`（最初はビルド時の静止画 `/spacetime/hero-*.png` と曲線を出し、つまみを動かすと Worker で計算し直して重ねる）。
- `src/styles/global.css` — 色・書体・型の段階のトークン（`:root`）と全体の組み方。色はデータ（ステージの上）だけが持ち、紙と墨は無彩色に近い。ステージの色は `src/viz/colormap.ts` の `STAGE` と揃える。
- `src/content/phenomena/<slug>/` — 1 現象 1 フォルダ: `index.mdx`（解説）・`sim.ts`（初期値とパラメータ）・`verify.test.ts`（数値検証）。事前計算だけのページは `sim.ts` の代わりに `precompute.ts`。`presets.ts`（任意）はベンチの「やってみる」（パラメータの組 2〜3 個。主張は `verify.test.ts` の `[やってみる] <label>` のテストが確かめる。型は `src/site/presets.ts`）。追加の手順は [docs/adding-a-phenomenon.md](docs/adding-a-phenomenon.md)。
- `src/layouts/BaseLayout.astro` — 全ページ共通の枠（フォーカスしたときだけ見える「本文へ移動」のスキップリンク、ヘッダー・フッター、Google Fonts の読み込み（本文の Shippori Mincho B1・UI の Zen Kaku Gothic New）、本番のホストだけで読み込む Google アナリティクスのタグ。[docs/deploy.md](docs/deploy.md) の「アクセス解析（Google Analytics）」）。`src/pages/privacy.astro` がプライバシーのページ（`/privacy/`）。
- `public/` — そのまま配信するファイル。Google Search Console の所有権確認ファイル（`search-console/google68763e476baafb50.html`。`firebase.json` の rewrite で `/google68763e476baafb50.html` に出す。消さない）と `robots.txt` を含む。サイトマップは `@astrojs/sitemap` がビルド時に生成する（[docs/deploy.md](docs/deploy.md) の「検索（Google Search Console）」）。
- `src/layouts/PhenomenonLayout.astro` — 現象ページの枠（題名・preprint の注記・方程式・シミュレーション・本文・「この計算の検証」欄）。`src/pages/index.astro` がトップ（「広がる／まとまる」の時空図（`src/hero/`）を大きく置き、その下に一覧と同じ幅の 2 列でサイトの紹介文（左）と図の注記（右。60rem 未満では 1 列で注記が先。ヒーローの題名とつまみも 60rem 未満では図の下に置く）を並べ、その下に 1 行の新着（最新の題名と日付、「ほか n 件」から一覧の新しい順へ）、「どこから読むか」の道筋の図（`#pathway`。題名だけの小さな札。列 = 段階、段 = 線形／非線形（段階 0 は分けない）。前提の無い札に「ここから」。線は `<script>` が札の位置から SVG で引き、同じ列の隣は縦の短い矢印、札を飛ばす線は列の外を回る。札を選ぶと直接の前提とこの先だけが濃く残る。60rem 未満では図を出さず、一覧の段階順が代わり）、一覧（各現象の時空図のサムネイル。並べ方は段階順（既定。段階の見出しで区切る）と新しい順で、選んだ方を覚える。方程式とタグの絞り込みはどちらでも効く。新着には墨の「新」の印。HTML は段階順で出す））。現象ページは題名の下に段階・前提・この先の帯（`.ph-path`）を出す。段階 0 のページ（`src/site/pathway.ts` の `isFormulaFree`）は、方程式を「式で見る」にたたみ、本文 → ベンチの順に出し、ベンチは `simple`（表示と保存・ずれのグラフと読み出しをたたんで始める）にする。方程式・タグは絞り込んだ一覧へのリンクで、末尾に「この先で使われるところ」（このページを前提にしているページ）と、それ以外の同じ方程式・同じタグのページを出す。

## コマンド

```sh
npm ci                # 依存関係を入れる（Node 22.23.4 以上。CI は .node-version）
npm test              # vitest。数値検証を含む全テスト（実測値は --reporter=verbose で出る）
npm run check         # 型チェック（astro check）
npm run build         # dist/ に静的サイトを出力
npm run preview       # dist/ を http://localhost:4321 で表示
firebase deploy --only hosting   # 手元から本番へデプロイ（build のあと）
```

- Markdown の処理系は Astro 7 の既定（Sätteri）ではなく `unified()`（`@astrojs/markdown-remark`）にして、remark-math + rehype-katex を使っている（`astro.config.mjs`）。
- PR ではプレビューチャンネルに、main へのマージで本番に GitHub Actions が自動でデプロイする（`preview.yml`・`deploy.yml`）。資格情報と手順は [docs/deploy.md](docs/deploy.md)。

## 題材の管理（Notion）

- 題材は Notion の親ページ「数学可視化サイト」（運用ルールを記載）の下のデータベース「題材」で管理する。リポジトリは公開なので、ページの URL や data source の ID はここに書かない。クラウドのエージェントは入口の指示文に、手元のセッションはコミットしない `CLAUDE.local.md` に持つ（無ければ Notion を名前で検索する）。
- 題材選び（編集担当・毎晩 20:00）と実装（実装担当・毎朝 6:00）は、Claude Code のクラウドのスケジュールで動くエージェントが行う（時刻は日本時間）。編集担当の仕事のうち分類の語彙を変える PR のレビューは、PR のラベルで起動する 3 つ目のクラウドのタスクが先に行う。手順の正本は [docs/agents/](docs/agents/README.md)。クラウドのタスクの指示文は、`origin/main` の手順書を読ませる入口だけで、その全文も docs/agents/README.md にある。
- 実装するのはステータスが「採用」の題材だけ。手順は親ページの運用ルールに従う。
- ステータスの流れ: 提案 → 採用 → 作業中 → レビュー待ち（PR が CI 待ち・CI 失敗）→ 公開（未査読）→ 公開済み（ユーザーが査読済み）。ほかに 取り下げ（公開をやめる）、見送り（作らない）、控え（編集担当が入れ替えで提案から外した。提案に戻せる）。
  - 「公開（未査読）」と「公開済み」の違いは Notion の中だけにあり、サイトの表示は同じ。
  - 「公開済み」「取り下げ」「見送り」はユーザーが決める。エージェントはそれに合わせて PR を出す（「取り下げ」→ フォルダを消す PR。「公開済み」「見送り」はサイト側の変更なし）だけで、ステータスを自分の判断で戻さない。
  - 「控え」は編集担当だけが使う（提案者 = エージェントの提案を、手薄な題材の提案と入れ替えるときに移す）。オーナーの「見送り」とは別物で、サイト側の変更は要らない。

## インフラ（GCP）

- 権限（SA・IAM・Workload Identity 連携）、データを持つもの（バケットなど）、お金がかかり続けるもの（予算など）、Firebase のプロジェクトと Hosting のサイト（入れ物だけ。中身のデプロイはこのリポジトリの CI）は、非公開のリポジトリ `yamayo-c/gcp-infra` が Terraform で管理する（2026-12-05 に取り込み済み。root は gcp-infra の `projects/dispersive-lab/`）。Cloud Run のジョブ `precompute` の定義と実行は、このリポジトリの `scripts/precompute.ts` が持つ（gcp-infra はジョブが使う SA・権限・バケットだけを持つ）。claude.ai のプロジェクト「dispersive-lab」のスレッドには gcp-infra も入っている。手順と決まりは gcp-infra の AGENTS.md。
- [docs/deploy.md](docs/deploy.md) の「認証」「事前計算」の節は、値の説明だけを残している。作ったときの gcloud の手順は、gcp-infra に取り込んだので消した（git の履歴にある）。手で作り直したり変えたりしない。変えるときは gcp-infra の PR → CI の apply。
- 新しく要るものは、同じスレッドで gcp-infra の PR → gcp-infra の CI の apply → このリポジトリの PR の順に進める。

## GitHub

- リモートのオーナーは `yamayo-c`。
- 開発はふだん claude.ai のプロジェクト「dispersive-lab」（クラウド）のスレッドで行う。main から作業用のブランチを切って PR を出し、main に直接 push しない。
- PC（手元のセッション）で gh を使うときは、`GH_TOKEN=$(gh auth token --user yamayo-c)` を付けて実行する。クラウドの gh は環境が設定済みなので要らない。
