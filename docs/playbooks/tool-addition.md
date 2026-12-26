# Playbook: ツールの追加

**いつ読むか**: 新しいツールを追加する直前 / 既存ツールの削除・slug 変更をする直前（下の手順で触る箇所と、`.agents/rules/common.md` 4 章の表を逆にたどる）。

## 手順

1. `src/components/tools/ToolName.tsx` を作成
2. `src/pages/tools/tool-slug.astro` を作成（`client:load` で React コンポーネントをマウント）
3. `src/data/tools.ts` の `toolEntries` にエントリを追加（slug / name / description / category / yomi）。表示順は `yomi`（ひらがな）の五十音順で自動ソートされる
4. `src/components/ui/ToolIcon.astro` にアイコン（SVG、`{...attrs}` 展開・`currentColor` 方式）を追加。漏れは `tests/meta/tool-icon-coverage.test.ts` が検出
   4.1. 関連の深いツールがあれば、`src/data/tools.ts` の `relatedToolGroups` のまとまりに加える（ツールページ末尾の「関連ツール」に出る。`docs/decisions.md` [210]）
5. `tests/e2e/visual-regression-pages.ts` の `PAGES` に `/tools/<slug>` を追加。漏れは `tests/meta/vrt-pages-coverage.test.ts` が検出
   - baseline は CI の `Update Visual Regression Baseline` workflow（`workflow_dispatch`）で生成する。mac とのフォント描画差があるためローカル生成は不可。エージェントが起動できるかはトークン権限次第（Claude Code on the web は不可 → `.claude/rules/github-web-session.md`）
   - この workflow は対象ブランチへ直接コミットを push するので、その後ローカルから push する前に `git pull --rebase origin <branch>` する
6. `.agents/rules/common.md` 4 章に従い `README.md` / `SPEC.md` / `docs/decisions.md` を更新
7. `docs/tool-candidates.md` 由来のツールは、マージ時に該当行の「状態」列へ ✅ と PR 番号を記載

入力欄・ボタン・エラー表示等を作る前に `src/components/ui/` の共通コンポーネントを確認する（一覧は `.agents/rules/ui-conventions.md`）。
