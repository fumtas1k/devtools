# Third-party Skills の出典とライセンス

このディレクトリには自作スキルに加え、外部リポジトリ由来のスキル（`npx skills add` で導入、`skills-lock.json` で管理）が含まれる。出典とライセンスは以下のとおり。

| スキル                                       | 出典                                                                    | ライセンス                                                                                                          |
| :------------------------------------------- | :---------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| receiving-code-review / systematic-debugging | [obra/superpowers](https://github.com/obra/superpowers)                 | MIT（[LICENSE-superpowers](./LICENSE-superpowers)）                                                                 |
| grill-me                                     | [mattpocock/skills](https://github.com/mattpocock/skills)               | MIT（[LICENSE-mattpocock-skills](./LICENSE-mattpocock-skills)）                                                     |
| vercel-react-best-practices                  | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | MIT（upstream に LICENSE ファイルは無く [README](https://github.com/vercel-labs/agent-skills#license) で MIT 宣言） |
| dads-design-system / test-gates / retro      | 本リポジトリ自作                                                        | 本リポジトリのライセンスに従う                                                                                      |

## systematic-debugging の固定と更新

`systematic-debugging` は [superpowers v7.1.0 のコミット `522986dabe61efd8bee711a6ffe30df679cf6195`](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195) に固定し、ディレクトリ全体を upstream と一致させる。本文は廃止済みの `test-driven-development` / `verification-before-completion` を参照しているが、vendor 本文は編集しない（decisions [200]）。

再現・更新時は対象コミットを取得し、リポジトリルートで現行との差分を出す。一括 `skills update` や npm 依存更新は行わない。

```bash
(
set -euo pipefail
mkdir -p /tmp/codex/skills-vendor
scratch=$(mktemp -d /tmp/codex/skills-vendor/XXXXXX)
printf 'Temporary directory: %s\n' "$scratch"
git clone --no-checkout https://github.com/obra/superpowers.git "$scratch/upstream"
git -C "$scratch/upstream" archive 522986dabe61efd8bee711a6ffe30df679cf6195 skills/systematic-debugging | tar -x -C "$scratch"
git -C "$scratch/upstream" rev-parse 522986dabe61efd8bee711a6ffe30df679cf6195:skills/systematic-debugging
diff -ru .agents/skills/systematic-debugging "$scratch/skills/systematic-debugging" || [ "$?" -eq 1 ]
)
```

本文・script・参照 md の差分をすべて読み、外部通信、秘密値の出力、危険なコマンドがないことを確かめてから、ディレクトリごと置き換える（取得した script は実行しない）。置き換えて stage した後、`git write-tree --prefix=.agents/skills/systematic-debugging/` の出力が上の `rev-parse` の出力と一致することを確かめる。終わったら一時ディレクトリを `bash scripts/rm-tmp.sh -r <path>` で削除する。

`skills-lock.json` の `systematic-debugging.ref` を上記の完全な SHA にし、`computedHash` は公式 [skills](https://github.com/vercel-labs/skills) CLI 1.7.5 の配布 bundle で確認した `computeSkillFolderHash` と同じ次の手順で計算する（CLI は実行しない）。他のエントリは変更しない。

```bash
node --input-type=module <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root = '.agents/skills/systematic-debugging';
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['.git', 'node_modules'].includes(entry.name) ? [] : files(file);
    return entry.isFile() ? [path.relative(root, file).split(path.sep).join('/')] : [];
  });
}
const hash = crypto.createHash('sha256');
for (const file of files(root).sort((a, b) => a.localeCompare(b))) {
  hash.update(file);
  hash.update(fs.readFileSync(path.join(root, file)));
}
console.log(hash.digest('hex'));
NODE
```
