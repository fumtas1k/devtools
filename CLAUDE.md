# CLAUDE.md

このファイルは、リポジトリ内のコードを扱う際に Claude Code (claude.ai/code) へ指示を提供します。

@.agents/rules/common.md

---

## Claude 固有の運用ルール

Claude Code 固有の補足は `.claude/rules/` に置く（`@import` しなくても自動で読み込まれる。Codex 固有の事項は `AGENTS.md`）。

`.claude/rules/ui-conventions.md` は `.agents/rules/ui-conventions.md` への symlink で、frontmatter の `paths` に一致するファイルを扱ったときだけ読み込まれる。**UI や E2E を新しく設計・実装するときは、最初の編集より前に自分で読む**（自動の読み込みは該当ファイルに触れてからになる）。

### 実装後の Codex レビュー

コード変更を伴う作業は、PR 作成前に `codex review --base origin/develop --effort high` を**単独で**実行する（`cd` 前置・パイプ・リダイレクトを付けると `sandbox.excludedCommands` に一致せず起動に失敗する）。指摘は `receiving-code-review` skill の基準で精査して対応してから PR を作る。モデルは指定せず `~/.codex/config.toml` の設定に従う（ID を固定すると旧世代のまま残るため）。docs のみの変更は対象外。`.agents/rules/common.md` 6.9 節の reviewer subagent はこれで置き換える。

`codex` が使えない環境（Claude Code on the web 等）では、Opus のサブエージェントを effort high 以上で起動してレビューさせる（Agent tool の `model: "opus"` / `effort: "high"`）。読み取り専用で、指摘は重大度・該当箇所・根拠付きで報告させる。

### 実装を委ねるときのモデル

実装を別セッション（`create_session`）やサブエージェントに委ねるときは **Sonnet（effort high）** を指定し、レビューだけを Opus（effort high）にする。モデルを省略すると親と同じ Opus で動き、5 時間枠をすぐ使い切る。

- `create_session`: `model: "claude-sonnet-5-6"`（現行の Sonnet の ID）。effort はこのツールで指定できないため、起動後にユーザーへアプリでの切り替えを依頼する
- Agent tool: `model: "sonnet"` / `effort: "high"`

---

## プラグイン / vendor skill

- 共有プラグインは `.claude/settings.json` の `enabledPlugins` に宣言する（`context7` / `claude-md-management`）。cloud では宣言だけでロードされず、SessionStart hook は条件付きで install を試行する。成功やロードは別途確認する → `docs/setup/plugins.md`。
- superpowers 由来の skill はプラグインではなく、`receiving-code-review` と `systematic-debugging` の 2 件だけを `.agents/skills/` に vendor している（`skills-lock.json` 管理、出典は `.agents/skills/README.md`）。
- UI のデザイン判断は `dads-design-system` skill を使う（frontend-design は使わない。`docs/decisions.md [134]`）。
- セットアップ・トラブルシュート → `docs/setup/plugins.md`

---

## Agent Teams

`.claude/settings.json` で Agent Teams（実験的機能）を有効化し、`teammateMode: "tmux"` を指定している。tmux / iTerm2 以外（VS Code 統合ターミナル等）で使う場合は `"in-process"` にする。teammate ごとに context を持ちトークン消費が大きいので、担当ファイルが重複しない独立した作業に限る。

詳細 → [Agent teams](https://code.claude.com/docs/en/agent-teams)
