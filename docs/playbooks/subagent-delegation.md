# Playbook: サブエージェントへの委譲

**いつ読むか**: 実装や調査をサブエージェントに委譲する直前。委譲するかどうかの判断と reviewer subagent の適用範囲は `.agents/rules/common.md` 6.9 章が正本。

## 委譲するときのルール

- 委譲の前に計画（`.agents/rules/common.md` 10 章の ATC か plan）を書く。範囲・共通部品の既定値など設計判断は親が決め、必要ならユーザーと合意してから渡す。判断を subagent に預けない（PR #916 で計画なしに渡し、範囲の認識がユーザーとずれて実装をやり直した）
- 目的・制約・完了条件・スコープ外を初回プロンプトで完結させ、矛盾する設計指示を混ぜない（PR #217）
- 親は初回指示に作業 worktree の絶対ルートを明記する。子は編集前に `pwd` で現在地を確認し、`git rev-parse --show-toplevel` の結果を親の指定ルートと照合する。異なる場合は指定ルートへ移動して再確認し、解消しなければ編集せず親に報告する。`Edit` / `Write` には指定 worktree 配下の絶対パスを使う
- 完了報告は依頼項目ごとに「実装 / 既存で十分 / スキップ理由」を要求し、親が依頼数と突き合わせる（PR #218 で 3 件中 1 件のみ実装で「完了」報告）
- 子がコミットした場合は完了報告に最終 commit SHA とそのコミットが存在する branch 名を明記し、親が push 対象と照合する。コミットしていない場合は未コミットと明記する
- subagent が `package.json` を変えたら、`git diff origin/develop --name-only` に `package-lock.json` も含まれるか親が確認する。漏れていれば `npm install --package-lock-only --cache "$TMPDIR/npm-cache" --no-audit --no-fund` で同期し、別コミットで push する（PR #181）
- `gh pr edit` 等の ask 経路は subagent から非対話 deny されるので親が引き取る（PR #189）
