# scripts/

このディレクトリには、開発・CI 運用を補助する bash スクリプトを配置します。

## `scripts/` vs `.claude/scripts/` の使い分け

「誰が呼ぶか」で配置先を分ける:

| 配置先             | 呼び出し元                                                                                    | 例                                       |
| ------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `scripts/`         | 人間 / CI workflow / `package.json` script / Claude が Bash 経由で叩く汎用ユーティリティ      | `check-followup-refs.sh`                 |
| `.claude/scripts/` | Claude Code harness のみ (`.claude/settings.json` の `hooks.*` / `statusLine.command` 等から) | `test-edit-context.sh` (PreToolUse hook) |

汎用性のあるユーティリティは `scripts/` 側に置き、Claude Code 設定駆動の挙動 (hook handler、status line generator 等) は `.claude/scripts/` 側に置く。`.claude/scripts/` のスクリプトは Claude Code を使わない開発者には実行されないため、CI / package.json から参照しないこと。

---

## check-followup-refs.sh

PR レビュー返信や教訓記録に「先送り表現」（予定 / 候補 / follow-up 等）が含まれているのに対応する issue 番号が併記されていない場合を検出する。
issue 番号は同じ行、または同じ段落・箇条書き項目の直前・直後の行に記載する。
引用や箇条書きの境界を越えた番号、コードブロック・HTML コメント内の番号は参照として扱わない。
簡易的な判定のため、インラインコードは同一行で閉じる場合に対応する。エスケープされたコメント開始記号や複数行のインラインコードを含む場合は、結果を手動で確認する。

### 使い方

```bash
# 単一ファイル
./scripts/check-followup-refs.sh docs/agent-lessons.md

# 複数ファイル / glob
./scripts/check-followup-refs.sh /tmp/claude/issues/reply-pr-*.md

# リポジトリルートで、明示したファイルの index 全文を確認
bash scripts/check-followup-refs.sh --index -- docs/agent-lessons.md
```

`--index` は先頭引数の場合のみ予約し、後続の `--` と 1 件以上のリポジトリルート相対パスが必須。変更ファイルの自動列挙は行わない。通常ファイルの stage 0 を読み、作業ツリーや HEAD との差分にかかわらず全文を検査する。先頭の `./` は省略できるが、絶対パスや `..`、空・`.` 等の非正規パス要素は使えない。削除済み、未追跡、競合中、ディレクトリ、symlink、submodule はエラー。

それ以外の呼び出しは従来どおり literal なファイルパスとして扱う。先頭にある名前 `--index` を通常ファイルとして読むには `./--index` と指定する。単独の `--` や未知のフラグ風の名前も通常のファイルパスとして扱う。

### 終了コード

- `0`: 先送り表現が無いか、すべてに issue 番号が併記されている
- `1`: 起票忘れ疑いあり（標準出力に該当行、標準エラーに対応方法ヒント）
- `2`: チェック対象がない、または index モードで入力・取得・処理に失敗

通常モードでは存在しないファイルをスキップする。他にチェック対象があれば、その結果に応じて `0` または `1` を返す。index モードでは、複数指定のうち 1 件でも取得できなければ `2` を返す。

### テスト

```bash
# 通常のテストに含まれる（この回帰テストだけを実行する場合）
npm run test -- tests/meta/check-followup-refs.test.ts

# shell テストを直接実行する場合
bash tests/scripts/check-followup-refs.test.sh
```

`npm test` は既存の shell 回帰テストと `docs/agent-lessons.md` / `docs/decisions.md` の検査を実行する。PR 投稿本文の自動検査は含まない。

### 関連

- `.agents/rules/common.md` 6.4 章（先送り時は issue 化必須）
- `feedback_commander_checklist.md` F 章（メモリ）

---

## rm-tmp.sh

Claude・Codex エージェントが作成した一時ファイルを安全に削除するヘルパー。`/tmp/claude/` および `/tmp/codex/` 配下のみ削除を許可し、それ以外のパス（traversal 含む）は拒否する。

### 使い方

```bash
bash scripts/rm-tmp.sh <path>
bash scripts/rm-tmp.sh -f <path>
bash scripts/rm-tmp.sh -r /tmp/claude/somedir/
```

### 終了コード

- `0`: 削除成功
- `1`: 許可外パスへのアクセスを拒否
- `2`: 引数エラー（未サポートオプション・引数なし）

### テスト

```bash
npm run test -- tests/meta/rm-tmp.test.ts
```

### 関連

- `.claude/rules/git-and-fs.md`（Claude Code での使用方法）
- `.codex/rules/default.rules`（Codex での allow ルール）

---

## test-vrt-comment-build.sh

VRT の「PR comment 本文を組み立て」step（`.github/workflows/visual-regression.yml`）の
失敗 spec 抽出 pipeline を bash 環境下で再現し、3 つのケースを検証する。

この step は VRT 失敗時のみ通る経路で CI 実証手段がないため、スクリプトで再現する（issue #324）。

### ケース

- **ケース A（陰性対照）**: ✘ 0 件の空 log を入力 → sentinel 行まで到達し exit 0 することを確認
- **ケース B（陰性対照）**: ✘ 行 + `(retry` 行を含む fixture log を入力 → 期待形式の行が出力されることを確認
- **ケース C（陽性対照）**: `|| true` を外した旧実装で空 log → 途中で中断して exit non-zero になることを確認

### 使い方

```bash
bash scripts/test-vrt-comment-build.sh
```

### 終了コード

- `0`: 全ケース pass
- `1`: いずれかのケース fail

### テスト

```bash
npm run test -- vrt-comment-build-script
```

### 関連

- `.github/workflows/visual-regression.yml`（対象 step: `PR comment 本文を組み立て（失敗 spec 名込み）`）
- `tests/meta/vrt-comment-build-script.test.ts`（CI 組み込みテスト + workflow との pipeline drift 検知）
- issue #324

---

## check-lockfile-release-age.mjs

Dependabot の更新 PR の lockfile 差分のうち、新しく入った版が公開から指定日数以上たっているかを確認する。例外は `--allow` に完全一致する `name@version` だけ（advisory の `first_patched_version`）。`dependabot-auto-merge.yml` が自動マージの前に呼ぶ（`docs/decisions.md` [132]）。

### 使い方

```bash
node scripts/check-lockfile-release-age.mjs <base-lock> <head-lock> [--allow <name>@<version>[,...]] [--min-days 7]
```

### 終了コード

- `0`: 例外以外はすべて公開から `--min-days` 日以上たっている
- `1`: 次のどれかに当たる
  - 若すぎる版がある
  - 公開日時（`npm view <name>@<version> time`）を取得できない版がある
  - registry 外を指す `resolved` がある
  - lockfile が v2 未満
- `2`: 引数エラー（名前だけの `--allow` を含む）

### テスト

`tests/meta/check-lockfile-release-age.test.ts`（PATH 上の偽 `npm` で CLI の経路も検証する）

## check-acceptance-guard.mjs

PR の差分から、受け入れシナリオ（`tests/e2e` の Playwright spec）を弱める変更を検知する。spec の削除・`tests/e2e` 外への移動、`skip` / `fixme` / `only` / `fail` や test の別名の増加、test 宣言の減少、`playwright.config.ts` の変更、E2E の workflow の移動・削除や実行条件の変更、`test:e2e` の行の削除・変更、ガード自身の変更が対象。`acceptance-guard.yml` が `pull_request` で、実行時点の develop の版を呼ぶ（`docs/decisions.md` [202] / [203]）。

### 使い方

```bash
node scripts/check-acceptance-guard.mjs <base-sha> <head-sha>
```

`ACCEPTANCE_APPROVED=true`（PR に `acceptance-change-approved` ラベルがある）のときは、検知内容を warning で出して通す。

### 終了コード

- `0`: 検知なし、または承認ラベルあり
- `1`: 検知あり
- `2`: 引数エラー（40 桁の sha 以外）、または差分を取得できない

### テスト

`tests/meta/acceptance-guard.test.ts`（一時 git リポジトリで違反コミットを作り、CLI の経路で検知することを確かめる。workflow の安全上の前提も固定する）
