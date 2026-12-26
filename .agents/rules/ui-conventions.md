---
paths:
  - 'src/**/*.{tsx,astro,css}'
  - 'tests/e2e/**/*.ts'
---

# UI 実装・E2E 詳細規約

UI コンポーネントの変更時と、Playwright で UI 確認・E2E テストを書く際に参照する。色・角丸の使用制限は `.agents/rules/common.md` 7 章が正本。DADS の値は `dads-design-system` skill を参照。

---

## 1. 共通 UI コンポーネント

新しい入力欄・ダウンロードボタン・エラー表示等を実装する前に `src/components/ui/` の既存コンポーネントを必ず確認すること。

| コンポーネント        | 用途                                                                                                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InputField`          | ラベル・入力欄・エラー・ヒント・サンプルボタンをまとめたフォームフィールド                                                                                                                                                                                                          |
| `ErrorMessage`        | エラーテキスト表示（`role="alert"` 付き）                                                                                                                                                                                                                                           |
| `DownloadButton`      | 統一デザインのダウンロードボタン（アイコン内蔵）                                                                                                                                                                                                                                    |
| `DownloadButtonGroup` | SVG/PNG ダウンロードボタンペア                                                                                                                                                                                                                                                      |
| `CopyButton`          | クリップボードコピーボタン                                                                                                                                                                                                                                                          |
| `ToggleGroup<T>`      | 排他選択トグル（モード切替等）                                                                                                                                                                                                                                                      |
| `ToggleChips<T>`      | 多選択トグルチップ群。`<fieldset>`/`<legend>` で意味付け、各チップは `aria-pressed` ボタン。`count` prop で件数バッジ表示（マスク検出件数等）、`token` prop で文字トークンを等幅バッジ表示（フラグ g/i/m 等）、`legendVisible={false}` で見出しを sr-only 化（a11y ツリーには残す） |
| `FileInputButton`     | ファイル選択ボタン。label 内包 input 構造で `:has(input:focus-visible)` によるキーボードフォーカス可視化に対応                                                                                                                                                                      |
| `TextFileButton`      | テキストファイルを開くボタン（`useTextFileInput` と組み合わせる）。完了は sr-only の aria-live で読み上げる。ドロップ先は `TextFileDropZone` で入力欄を包む。独自の読み込み処理を持つツールは同じ文言の `OpenFileButton` を使う。配置は 2 章「ファイル読み込みの置き場所と文言」    |
| `FileDropZone`        | ファイル自体を入力にするツールのドロップ枠（破線の枠・説明・「ファイルを選択」・補足）。枠全体がドロップ先                                                                                                                                                                          |
| `NotificationBanner`  | DADS color-chip 型の通知バナー（variant: warning/error/info/success、title + 本文）                                                                                                                                                                                                 |
| `StatusBadge`         | 状態を表す filled ピルバッジ（tone: error/success/warning/info）。`decorative` prop で `aria-hidden` を付与し、隣接する通知バナー等が意味を担保する文脈での二重読み上げを抑制できる                                                                                                 |
| `ChipLabel`           | アウトライン型ラベルチップ（tone: error/info/neutral、任意 icon）                                                                                                                                                                                                                   |
| `RemoveButton`        | 繰り返しリストの行・カードを取り除くアイコンのみの × ボタン。`label` 必須。クリア・閉じるには使わない                                                                                                                                                                               |
| `ActionButton`        | 汎用の操作ボタン（variant: primary/secondary/text/danger、`loading` 対応）。サイズは 2.7 節                                                                                                                                                                                         |
| `ClearButton`         | 入力や結果のクリアボタン。入力があるときだけ出す場合は `focusAfterClearId` で主な入力欄へフォーカスを戻す。同じ画面に複数あるときは `ariaLabel`（「クリア」を含める）で区別する                                                                                                     |
| `SampleButton`        | サンプル入力ボタン。配置は 2 章「サンプルボタンの配置」                                                                                                                                                                                                                             |
| `SampleInputGroup`    | 1 回のサンプル入力で同時に埋まる複数欄をまとめるグループ                                                                                                                                                                                                                            |
| `BareInput`           | ラベルなしの入力欄（グリッド内など）。通常は `InputField` を使う                                                                                                                                                                                                                    |
| `Select`              | プルダウン選択                                                                                                                                                                                                                                                                      |
| `CountInput`          | 生成数の入力欄と生成ボタンのセット                                                                                                                                                                                                                                                  |
| `OutputField`         | ラベル・コピーボタン付きの読み取り専用出力欄                                                                                                                                                                                                                                        |
| `ResultTable`         | 列定義から描画する結果テーブル                                                                                                                                                                                                                                                      |
| `Section`             | 見出しと右側の任意要素を持つセクション                                                                                                                                                                                                                                              |
| `ProgressBar`         | 上限に対する進捗バー（超過表示あり）                                                                                                                                                                                                                                                |
| `StatusIcon`          | 状態アイコン（success/error/warning/info）                                                                                                                                                                                                                                          |

---

## 2. UI スタイリングパターン

### 2.1 ホバー・フォーカス時の色変化

`style` 属性・`element.style` は使えない（common.md 7 章）。ホバー / 状態色は `src/styles/components/`（ツール固有なら `src/styles/tools/`）の `@layer components` に `:hover` / `[aria-pressed="true"]` 擬似クラスごと semantic class を定義し、`className` で適用する（`hover:` variant が使えない理由は 2.8 節）。

- 既存例: `.btn-clear`（透過 → `--color-bg-subtle`）、`ActionButton` の `.btn-action--{variant}`
- ボタンの hover は **`:hover:not(:disabled)` と `:focus-visible:not(:disabled)` を同じ視覚反応で定義**する（キーボード利用者にも同等のフィードバックを出し、disabled 時は反応させない）
- **`outline-none` を付けない**。global の `:where(...):focus-visible` ルール（`src/styles/base.css`、specificity 0）を上書きしてキーボードのフォーカスリングが消える

### 2.2 ボタン高さの揃え

`.caption` / `.body-emphasis` は line-height 1.7 のため、横並びで高さを揃えるときは `leading-none` を併記する（`className="caption leading-none"`）。

### 2.3 横並び ↔ 縦並びレスポンシブ

切替レイアウトは **`w-full md:flex-1 min-w-0`** をセットで使う（`min-w-0` が無いと長いコンテンツがはみ出す）。

### サンプルボタンの配置

- 1 欄に直接入力する場合は、連動する欄があっても入力元の欄のラベル行右端に `InputField.onSampleClick` を使う。複数のサンプルを選べる場合は `headerRight` に共通の `SampleButton` を置き、種類をラベルに含める。狭い画面で複数の操作が折り返す場合は `stackHeaderOnMobile` を使い、ラベルの下に操作をまとめる。
- 1 回の操作で複数欄に直接入力する場合は `SampleInputGroup` で関連を示し、先頭の入力欄のラベルに操作を添える。サンプルだけの行をグループの外に作らず、比較・解析などの実行ボタンとは並べない。

### ファイル読み込みの置き場所と文言

使い方で 2 種類に分け、ボタン名に「JSON」「画像」など種類を入れない（種類は枠の説明・ヒント・`accept` で伝える。`docs/decisions.md [212]`）。

- **中身を入力欄に読み込む**（JSON 系・MCP 設定・証明書・鍵・CSR など）: 入力欄のラベル行（`headerRight`）に「ファイルを開く」（`TextFileButton` / `OpenFileButton`）。サンプルボタンの左に置く。入力があるときだけ出すクリアは、さらにその左。例外は JSON差分（変更前のラベル行がサンプル操作で埋まるため、入力欄の下）。
- **ファイル自体が入力**（ハッシュ・HAR・文字コード変換・Base64 エンコード・QR 読み取りなど）: `FileDropZone` の枠の中に「ファイルを選択」。選択中のファイル名は枠の `children` に置く。

### 2.4 ToggleGroup のモード切替時のリセット要否

| トグルの種類                                 | リセット | 理由                       |
| :------------------------------------------- | :------- | :------------------------- |
| 操作の種類が変わる（エンコード/デコード等）  | する     | 入力の期待形式が変わる     |
| 同じ操作のサブバリアント（標準/URL-safe 等） | しない   | 出力比較のために保持が便利 |

### 2.5 live region は小さい要素に限定する

リアルタイム変換系ツールで、結果領域全体に `aria-live` / `role="status"` を付けない（1 文字編集ごとに全体が再アナウンスされる）。「結果の 1 行要約」など小さく安定した要素だけを live region にする。`role="status"` は暗黙で `aria-live="polite"` を持つので併記しない（PR #746）。短い通知だけを sr-only の要素で読み上げる例は `JwtDecoder`。

### 2.6 操作要素は 44×44px

見た目が 44px 未満の操作要素は、`.hit-area`（または `src/styles/components/hit-area.css` の `.hit-area` 系に登録済みの class）で透明な `::after` のタップ領域を 44×44px に広げる。隣の操作要素の見た目の範囲に食い込まないよう、直前・直後の要素とは `(44 − 見た目の高さ) / 2` 以上離す。奪う・届かないは `tests/e2e/touch-targets.spec.ts` が全ツールで検知する。文中のインラインリンク（`.text-link` を段落内で使う場合）には付けない（パンくずなど単独のリンクは `.hit-area` を足す）（`docs/decisions.md [152]`）。

### 2.7 ボタンサイズの使い分け

操作ボタン（`ActionButton` / `DownloadButton` / `FileInputButton`）は compact（36px）が基本で、既定のまま使う。入力欄（48px）と横に並ぶときだけ `ActionButton` に `size="field"`（48px）を指定する。トグルは compact ボタンと並ぶとき `ToggleGroup size="sm"` にする（根拠 `docs/decisions.md [168]`）。

### 2.8 `@layer components` の手書き class は variant 非対応

`src/styles/components/` と `src/styles/tools/` の `@layer components` 内で手書き定義した class に `hover:` / `focus:` / `aria-pressed:` 等を付けても CSS rule が生成されず、silent regression する（PR #277）。`@theme` 由来の utility は variant 対応する。

hover 等が必要なら、専用 class を `:hover` 擬似クラスごと `@layer components` に定義する（`.btn-clear` / `.hover-bg-subtle` 等）。追加後は `npm run build` して `dist/_astro/BaseLayout.*.css` に rule が出ているか確認する。

### 2.9 Tailwind の scan 除外と CSS ファイルの追加

`src/styles/global.css` の `@source not` 群（対象と理由は同ファイルのコメントが正本）は、実装コード以外に書かれた class 名が本番 CSS に混入するのを防いでいる。不要に見えても削除しない。実装コード以外のディレクトリを新設したら同じ箇所に足す。

`@source not` は `global.css` にだけ置く（パスが `global.css` 基準で、`tests/meta/tailwind-source-exclusions.test.ts` もそこを検査する）。`src/styles/` は Tailwind の scan 対象なので、md（README 等）を置かない。CSS ファイルを足したら `global.css` に `@import` する（漏れは `tests/meta/styles-imports.test.ts` が検出する）。

### 2.10 主ボタンの Cmd/Ctrl+Enter

入力欄の内容をボタンで処理するツールは、入力欄の `onKeyDown` に `onSubmitShortcut(run, canRun)`（`src/utils/submitShortcut.ts`）を渡し、主ボタンに `aria-keyshortcuts={SUBMIT_SHORTCUT_KEYS}`、ボタンの横に `SubmitShortcutHint` を置く。入力するたびに結果が変わるツールには付けない（根拠 `docs/decisions.md [209]`）。

---

## 3. Playwright での確認手順

### 3.1 目視確認チェックリスト

UI 変更時は **PC (1280x800)** と **スマホ (390x844)** の両方でスクリーンショットを撮り、コミット前に確認する:

- 入力・出力エリアの上端揃え／スマホ幅での縦並び切替
- ボタンの隠れ・重なり／ラベル行高さの左右揃え
- フォーカスリングの見切れ／タップ領域 ≥ 44x44px

### 3.2 撮影手順

キャッシュとストレージ（`caches.delete` / `localStorage.clear` / `sessionStorage.clear`）を消してから開き、1280x800 → 390x844 の順に撮影する。

### 3.3 ロケーター・アサーション

- `getByRole` / `getByText` / `getByLabel` を使う。`locator('[role="X"]')` のような属性セレクタは使わない。
- `page.evaluate` による DOM 直接操作より `expect` のオートリトライを優先する。

### 3.4 React island へ入力する spec は hydration を待つ

`/tools/*` で `fill` / `click` する spec は `beforeEach` で `await waitForReactHydration(page);`（`tests/e2e/helpers.ts`）を呼ぶ（`withProductionCsp` は内部で待機するので不要）。hydration 前の `fill` は React の `onChange` を発火させない。並列実行時にだけ顕在化する flaky になる（issue #750。CI も並列実行）。漏れは `tests/meta/e2e-hydration-wait-coverage.test.ts` が検出する。
