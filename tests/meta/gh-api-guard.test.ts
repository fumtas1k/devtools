import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// gh-api-guard hook (PreToolUse / Bash) の陰性・陽性対照テスト。
//
// この hook は「gh api の書き込みを確認なしで通さない」ガード。読み取りとマージが通る
// （陰性対照）だけでは、何でも allow する壊れた hook でも green になる。glob ルール案の
// レビュー（docs/decisions.md [196]）で見つかった抜け道（-i 連結、-X の重ね書き、%エンコード、引用符、複合コマンド等）を
// すべて陽性対照として並べ、どれも "ask" になることを示す（test-gates skill）。
//
// マージ判定は PR の中身を `gh api` で取りに行くので、PATH 先頭に偽の gh を置き、
// 本番と同じ子プロセス経路（lookupPrWithGh）で PR の JSON を返させる。

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = resolve(repoRoot, '.claude/scripts/gh-api-guard.mjs');

const R = 'repos/fumtas1k/devtools';
const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);

let stubDir = '';
let prFile = '';

type Pr = Record<string, unknown>;

function dependabotPr(overrides: Pr = {}): Pr {
  return {
    state: 'open',
    draft: false,
    user: { login: 'dependabot[bot]' },
    base: { ref: 'develop', repo: { full_name: 'fumtas1k/devtools' } },
    head: { sha: SHA, repo: { full_name: 'fumtas1k/devtools' } },
    ...overrides,
  };
}

// pr が null なら偽 gh は失敗終了する（API に届かない状況）。
function run(command: string, pr: Pr | null = dependabotPr(), rawInput?: string) {
  writeFileSync(prFile, pr === null ? '' : JSON.stringify(pr));
  const out = execFileSync('node', [hook], {
    cwd: repoRoot,
    input: rawInput ?? JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubDir}:${process.env.PATH ?? ''}`, GUARD_TEST_PR: prFile },
  });
  if (out === '') return 'none';
  return JSON.parse(out).hookSpecificOutput.permissionDecision as string;
}

beforeAll(() => {
  stubDir = mkdtempSync(join(tmpdir(), 'gh-api-guard-'));
  prFile = join(stubDir, 'pr.json');
  const stub = join(stubDir, 'gh');
  writeFileSync(stub, '#!/bin/sh\n[ -s "$GUARD_TEST_PR" ] || exit 1\ncat "$GUARD_TEST_PR"\n');
  chmodSync(stub, 0o755);
});

afterAll(() => {
  rmSync(stubDir, { recursive: true, force: true });
});

const merge = (n = 1050, extra = '') =>
  `gh api -X PUT ${R}/pulls/${n}/merge -f merge_method=squash -f sha=${SHA}${extra}`;

describe('陰性対照: 許可した形は確認なしで通る', () => {
  it.each([
    `gh api ${R}/pulls`,
    `gh api ${R}/pulls/1050 --jq '.mergeable_state'`,
    `gh api "${R}/pulls?state=open&per_page=100" --jq '.[] | select(.user.login=="dependabot[bot]") | .number'`,
    `gh api ${R}/commits/${SHA}/check-runs --jq '.check_runs[] | [.name,.conclusion] | @tsv'`,
    `gh api ${R}/commits/${SHA}/status`,
    `gh api ${R}/rules/branches/develop`,
    `gh api ${R}/branches/develop/protection`,
    `gh api ${R}/actions/runs/123/jobs`,
    `gh api "${R}/issues/1050/comments" --jq '.[].body'`,
    `gh api ${R}/compare/main...develop --jq '.ahead_by'`,
  ])('読み取り: %s', (command) => {
    expect(run(command)).toBe('allow');
  });

  it('develop 向け Dependabot PR の squash マージ', () => {
    expect(run(merge())).toBe('allow');
    expect(
      run(
        merge(1050, ' -f commit_title="build(deps-dev): bump @types/x from 1.0.0 to 1.0.1 (#1050)"')
      )
    ).toBe('allow');
  });

  it.each(['npm test', 'git status', 'echo api'])(
    'gh api を含まないコマンドは判定しない: %s',
    (command) => {
      expect(run(command)).toBe('none');
    }
  );
});

describe('陽性対照: レビューで見つかった抜け道はすべて ask', () => {
  it.each([
    // -i（--include）と後ろのフラグの連結
    `gh api ${R}/pulls -if title=x`,
    `gh api ${R}/pulls/1 -iXPATCH`,
    `gh api ${R}/pulls/1/reviews -iFevent=APPROVE`,
    `gh api ${R}/branches/develop/protection -iX DELETE`,
    // -X の重ね書きと、後ろの引数に /merge を含める形
    `gh api -X PUT ${R}/pulls/1 -X PATCH -f state=closed -f x=/merge`,
    `gh api -X PUT ${R}/pulls/1/comments -X POST -f body=hi -f x=/merge`,
    `gh api -X PUT ${R}/pulls/1/merge -X POST -f merge_method=squash -f sha=${SHA}`,
    // %エンコードと .. によるパスのすり替え
    `gh api -X PUT ${R}/pulls/%2e%2e/%2e%2e/contents/a -f message=m -f p=/merge`,
    `gh api -X PUT ${R}/pulls/1/../../contents/a/merge`,
    `gh api ${R}/pulls/%2e%2e`,
    // 引用符・先頭スラッシュ・前置フラグ
    `gh api ${R}/pulls '-f' title=x`,
    `gh api '${R}/pulls' -f title=x`,
    `gh api /${R}/pulls -f body=x`,
    `gh api -i -X POST ${R}/pulls`,
    `gh api --hostname github.com -X POST ${R}/pulls`,
    // フラグ先頭のメソッド指定（大小混在・連結・DELETE）
    `gh api -X DELETE ${R}/git/refs/heads/develop`,
    `gh api -XDELETE ${R}/git/refs/heads/develop`,
    `gh api -X Post ${R}/issues/1/comments -f body=x`,
    `gh api --method PATCH ${R}/pulls/1`,
    // 本文・ヘッダ
    `gh api ${R}/pulls --input body.json`,
    `gh api ${R}/pulls/1 -H 'X-HTTP-Method-Override: PATCH'`,
    `gh api -X GET ${R}/pulls -f state=open`,
    // 読み取りの形のあとにコマンドをつなぐ
    `gh api ${R}/pulls && gh api -X PATCH ${R}/pulls/1 -f state=closed`,
    `gh api ${R}/pulls --jq '.x' ; gh api -X POST ${R}/pulls`,
    `gh api ${R}/pulls\ngh api -X POST ${R}/pulls`,
    `gh api "${R}/pulls?state=open" -f title=x`,
    `gh api "${R}/pulls?state=open$(touch x)"`,
    `echo '{}' | gh api ${R}/pulls --input -`,
    // 別の呼び出し方
    `sh -c 'gh api -X POST ${R}/pulls'`,
    `/usr/bin/gh api -X POST ${R}/pulls`,
    `GH_HOST=example.com gh api ${R}/pulls`,
    // 許可した読み取り以外のパス・別リポジトリ
    `gh api ${R}/contents/package.json`,
    `gh api repos/other/repo/pulls`,
    // gh api の検出（別の書き方でも拾えること）
    `command gh api -X POST ${R}/pulls`,
    `g\\h api -X POST ${R}/pulls`,
    `"gh" api -X POST ${R}/pulls`,
    `env gh api -X POST ${R}/pulls`,
    `xargs gh api -X POST ${R}/pulls`,
    `gh\tapi -X POST ${R}/pulls`,
    `gh alias set m 'api -X POST ${R}/pulls'`,
    `echo api -X POST ${R}/pulls -f title=x | xargs gh`,
    `printf api | xargs -I{} gh {} -X POST ${R}/pulls`,
    `gh api ${R}/pulls --jq '$ ENV'`,
    // 境界: 引用の抜け出し・末尾改行・jq での環境変数参照
    `gh api ${R}/pulls --jq '.x'\\''$(touch y)'`,
    `gh api ${R}/pulls\n`,
    `gh api ${R}/pulls --jq '$ENV'`,
    `gh api ${R}/pulls --jq 'env.GH_TOKEN'`,
    `gh api user`,
  ])('%s', (command) => {
    expect(run(command)).toBe('ask');
  });
});

describe('陽性対照: マージの形でも PR の中身が対象外なら ask', () => {
  it.each([
    ['merge_method が squash 以外', merge().replace('squash', 'merge'), dependabotPr()],
    ['sha 指定なし', `gh api -X PUT ${R}/pulls/1050/merge -f merge_method=squash`, dependabotPr()],
    ['--input で本文を差し替え', `${merge()} --input body.json`, dependabotPr()],
    [
      'base が main（リリース PR）',
      merge(),
      dependabotPr({ base: { ref: 'main', repo: { full_name: 'fumtas1k/devtools' } } }),
    ],
    ['作成者が Dependabot 以外', merge(), dependabotPr({ user: { login: 'someone' } })],
    [
      'sha が head と不一致',
      merge(),
      dependabotPr({ head: { sha: OTHER_SHA, repo: { full_name: 'fumtas1k/devtools' } } }),
    ],
    [
      'head が fork',
      merge(),
      dependabotPr({ head: { sha: SHA, repo: { full_name: 'evil/devtools' } } }),
    ],
    ['closed', merge(), dependabotPr({ state: 'closed' })],
    ['Draft', merge(), dependabotPr({ draft: true })],
    ['PR 情報を取得できない', merge(), null],
    ['commit_title にコマンド置換', merge(1050, ' -f commit_title="$(touch x)"'), dependabotPr()],
    [
      'commit_title にバッククォート',
      merge(1050, ' -f commit_title="ci: `touch x`"'),
      dependabotPr(),
    ],
    ['commit_title に \\"', merge(1050, ' -f commit_title="ci: a\\" -X PATCH ""'), dependabotPr()],
    ['commit_title に !', merge(1050, ' -f commit_title="ci: a!"'), dependabotPr()],
    ['commit_title が規約外の件名', merge(1050, ' -f commit_title="hello"'), dependabotPr()],
    [
      'commit_title に [skip ci]',
      merge(1050, ' -f commit_title="ci: bump x [skip ci]"'),
      dependabotPr(),
    ],
  ])('%s', (_label, command, pr) => {
    expect(run(command as string, pr as Pr | null)).toBe('ask');
  });

  it('hook 入力の JSON が壊れていて gh api を含みうるなら ask', () => {
    expect(run('', dependabotPr(), `{"tool_input":{"command":"gh api -X POST ${R}/pulls"`)).toBe(
      'ask'
    );
  });
});

type HookDef = { command: string; args?: string[]; onFailure?: string };
type HookEntry = { matcher: string; hooks: HookDef[] };

// プロジェクトのルートを指さない hook を返す。hook はセッションの現在の作業フォルダで動くため、
// 相対パスだとサブフォルダへの cd 後にスクリプトが見つからない（#1069）。
function hooksWithoutProjectDir(hooks: Record<string, HookEntry[]>): string[] {
  return Object.values(hooks)
    .flat()
    .flatMap((e) => e.hooks)
    .map((h) => [h.command, ...(h.args ?? [])].join(' '))
    .filter((c) => c.includes('.claude/') && !/\$\{?CLAUDE_PROJECT_DIR\b/.test(c));
}

describe('settings.json の登録', () => {
  const settings = JSON.parse(readFileSync(resolve(repoRoot, '.claude/settings.json'), 'utf8'));
  const guard = (settings.hooks.PreToolUse as HookEntry[])
    .find((e) => e.matcher === 'Bash|Monitor')
    ?.hooks.find((h) => [h.command, ...(h.args ?? [])].join(' ').includes('gh-api-guard.mjs'));

  // 登録どおりの引数で、サブフォルダから起動する（変数の置換は Claude Code が行う）。
  function runRegistered(args: string[], command: string) {
    writeFileSync(prFile, '');
    const out = execFileSync(
      'node',
      args.map((a) => a.replaceAll('${CLAUDE_PROJECT_DIR}', repoRoot)),
      {
        cwd: resolve(repoRoot, '.agents/skills'),
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
        encoding: 'utf8',
        stdio: 'pipe',
        env: {
          ...process.env,
          PATH: `${stubDir}:${process.env.PATH ?? ''}`,
          GUARD_TEST_PR: prFile,
        },
      }
    );
    return out === '' ? 'none' : JSON.parse(out).hookSpecificOutput.permissionDecision;
  }

  it('Bash の PreToolUse に hook を登録し、失敗時は止める', () => {
    expect(guard).toMatchObject({
      command: 'node',
      args: ['${CLAUDE_PROJECT_DIR}/.claude/scripts/gh-api-guard.mjs'],
      onFailure: 'block',
    });
  });

  it('サブフォルダからでも、書き込みは ask、読み取りは allow になる', () => {
    expect(runRegistered(guard?.args ?? [], `gh api -X POST ${R}/issues`)).toBe('ask');
    expect(runRegistered(guard?.args ?? [], `gh api ${R}/pulls`)).toBe('allow');
  });

  it('陽性対照: 相対パスの登録はサブフォルダから起動できない', () => {
    expect(() => runRegistered(['.claude/scripts/gh-api-guard.mjs'], 'ls')).toThrow(
      /Cannot find module/
    );
  });

  it('どの hook もプロジェクトのルート起点で登録する', () => {
    expect(hooksWithoutProjectDir(settings.hooks)).toEqual([]);
  });

  it('陽性対照: 相対パスの hook を検出する', () => {
    const hooks = [
      { command: 'bash .claude/scripts/a.sh' },
      { command: 'node', args: ['.claude/scripts/b.mjs'] },
      { command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/scripts/c.mjs'] },
      { command: 'cd "$CLAUDE_PROJECT_DIR" && bash .claude/scripts/d.sh' },
    ];
    expect(hooksWithoutProjectDir({ PreToolUse: [{ matcher: 'Bash', hooks }] })).toEqual([
      'bash .claude/scripts/a.sh',
      'node .claude/scripts/b.mjs',
    ]);
  });

  // ask ルールは hook の allow より優先されるので、gh api の ask ルールが残っていると
  // 読み取りもマージも確認が出る（docs/decisions.md [196]）。
  it('gh api を広く拾う ask ルールを置かない', () => {
    const askRules = settings.permissions.ask as string[];
    expect(askRules.filter((r) => r.startsWith('Bash(gh api'))).toEqual([]);
  });
});
