#!/usr/bin/env node
// PreToolUse hook (Bash): `gh api` の呼び出しを引数の形で判定する。
//
// 目的: Claude Code on the web では `gh pr` 系が GraphQL 拒否で使えず、REST の `gh api` しか
//       使えない。Dependabot PR 番ルーティンを無人で回すため、次の 2 つだけを確認なしにする。
//         1. このリポジトリの読み取り（GET。メソッドや本文を変えるフラグを一切含まない決まった形）
//         2. develop 向け Dependabot PR の squash マージ（決まった形 + PR の中身を API で照合）
//       それ以外の `gh api` を含むコマンドは、形が判定できないものも含めてすべて "ask" を返す。
//
// なぜ permissions の glob ではなく hook か: ask ルールは hook の allow より優先されるため、
// allow を効かせるには ask の `Bash(gh api *)` を外す必要がある。glob の ask では `-iXPATCH`
// のようなフラグ連結や `-X` の重ね書きを列挙しきれず、書き込みが確認なしで通った
// （docs/decisions.md [196]）。ここでは許可する形を完全一致の正規表現で列挙し、
// 外れたものは安全側（ask）に倒す。
//
// 入出力: stdin に Claude Code の hook 入力 JSON。判定するときだけ stdout に
//         hookSpecificOutput を出す。`gh api` を含まないコマンドは無出力（通常の権限判定へ）。

import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REPO = 'fumtas1k/devtools';
const R = 'repos/fumtas1k/devtools/';

// GET で読むパス。どれも末尾まで固定の形で、`..` や `%` を含められない。
const READ_PATHS = [
  'pulls',
  'pulls/\\d+',
  'pulls/\\d+/(?:files|commits|reviews|comments)',
  'commits/[0-9a-f]{7,40}',
  'commits/[0-9a-f]{7,40}/(?:check-runs|check-suites|status|pulls)',
  'rules/branches/(?:develop|main)',
  'branches/(?:develop|main)',
  'branches/(?:develop|main)/protection',
  'actions/runs/\\d+',
  'actions/runs/\\d+/jobs',
  'actions/jobs/\\d+/logs',
  'issues/\\d+/comments',
  'compare/(?:develop|main)\\.\\.\\.(?:develop|main)',
].join('|');

// クエリは二重引用符で囲んだ形だけ許す（`&` を素で書くとシェルのバックグラウンド実行になる）。
// 引用符の中に置ける文字は英数字と `_=&.,-` だけ（`$` `` ` `` `\` `"` は入らない）。
const QUERY = '\\?[A-Za-z0-9_=&.,-]+';
// `--jq` は単一引用符で囲んだ 1 行だけ。中身はシェルに解釈されず、gh の出力の整形にしか使われない。
const JQ = " --jq '[^'\\n\\r]*'";

const READ_RE = new RegExp(
  `^gh api (?:${R}(?:${READ_PATHS})|"${R}(?:${READ_PATHS})(?:${QUERY})?")(?:${JQ})?$`,
);

// マージは引数の順番まで固定する。`-X` は 1 つだけ、本文は -f の 2〜3 個だけ。
// commit_title は二重引用符の中に `"` `$` `` ` `` `\` `!` と改行を含められない。
// 件名は Dependabot の形（Conventional Commits）に限り、CI を止める `[skip ci]` 等は許さない。
const TITLE_RE = /^(?:build\(deps(?:-dev)?\)|chore\(deps(?:-dev)?\)|ci): \S/;
const SKIP_CI_RE = /skip[ -]?ci|ci[ -]?skip|no[ -]?ci|skip[ -]?actions|actions[ -]?skip/i;
const MERGE_RE = new RegExp(
  `^gh api -X PUT ${R}pulls/(\\d+)/merge -f merge_method=squash -f sha=([0-9a-f]{40})(?: -f commit_title="([^"$\`\\\\!\\n\\r]*)")?$`,
);

// `gh` と `api`（または `alias`）が、順番を問わず別の語として現れるかを、引用符とバックスラッシュを外したうえで見る。
// 誤検知（`grep "gh api" docs` など）は ask になるだけなので、広めに拾う。
// `/usr/bin/gh` のようなパス指定も `gh` として扱う。
export function mentionsGhApi(command) {
  const tokens = command
    .replace(/["'\\]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/);
  if (!tokens.some((t) => t === 'gh' || t.endsWith('/gh'))) return false;
  // `echo api ... | xargs gh` のように `api` が `gh` より前に来る形もあるので、位置は問わない。
  // `gh alias set m 'api -X POST ...'` のあと `gh m` で呼ぶ経路を作らせないよう、alias 操作も拾う。
  return tokens.includes('api') || tokens.includes('alias');
}

function ask(reason) {
  return { decision: 'ask', reason };
}

// lookupPr(number) は GitHub の PR オブジェクト（REST の pulls/<n>）を返す。失敗時は例外か null。
export function decide(command, lookupPr) {
  if (typeof command !== 'string' || !mentionsGhApi(command)) return { decision: 'none' };

  if (READ_RE.test(command)) {
    // gh の jq は `$ENV` / `env` で hook 外のプロセス環境を出力できるので、読み取りでも確認する。
    if (/\$\s*ENV|\benv\b/.test(command)) {
      return ask('gh api-guard: --jq で環境変数を参照しているため確認します');
    }
    return { decision: 'allow', reason: `${REPO} の読み取り（GET）` };
  }

  const m = MERGE_RE.exec(command);
  if (!m) {
    return ask(
      'gh api-guard: 許可済みの形（このリポジトリの読み取り / Dependabot PR の squash マージ）と一致しないため確認します',
    );
  }

  const [, number, sha, title] = m;
  if (title !== undefined && (!TITLE_RE.test(title) || SKIP_CI_RE.test(title))) {
    return ask('gh api-guard: commit_title が Dependabot の件名の形ではないため確認します');
  }
  let pr;
  try {
    pr = lookupPr(number);
  } catch {
    pr = null;
  }
  if (!pr) return ask(`gh api-guard: PR #${number} の情報を取得できないため確認します`);

  const problems = [];
  if (pr.state !== 'open') problems.push('open ではない');
  if (pr.draft) problems.push('Draft');
  if (pr.user?.login !== 'dependabot[bot]') problems.push('作成者が Dependabot ではない');
  if (pr.base?.ref !== 'develop') problems.push(`base が develop ではない（${pr.base?.ref}）`);
  if (pr.base?.repo?.full_name !== REPO) problems.push('base が別リポジトリ');
  if (pr.head?.repo?.full_name !== REPO) problems.push('head が別リポジトリ');
  if (pr.head?.sha !== sha) problems.push('sha が PR の head と一致しない');
  if (problems.length > 0) {
    return ask(`gh api-guard: PR #${number} は自動マージの対象外です（${problems.join('、')}）`);
  }
  return { decision: 'allow', reason: `develop 向け Dependabot PR #${number} の squash マージ` };
}

function lookupPrWithGh(number) {
  const out = execFileSync('gh', ['api', `${R}pulls/${number}`], {
    encoding: 'utf8',
    timeout: 15000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(out);
}

function main() {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    let command = '';
    try {
      command = JSON.parse(raw)?.tool_input?.command ?? '';
    } catch {
      // 入力が読めないときは、gh api を含みうるなら安全側に倒す。
      command = mentionsGhApi(raw) ? null : '';
    }
    const result =
      command === null
        ? ask('gh api-guard: hook 入力を読めないため確認します')
        : decide(command, lookupPrWithGh);
    if (result.decision === 'none') return;
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: result.decision,
          permissionDecisionReason: result.reason,
        },
      }),
    );
  });
}

const invokedPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invokedPath === realpathSync(fileURLToPath(import.meta.url))) main();
