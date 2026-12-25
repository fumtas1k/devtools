#!/usr/bin/env node
// 受け入れシナリオ（tests/e2e の Playwright spec）を守るガード（docs/decisions.md [202]）。
//
// エージェントが「テストの側を直して CI を通す」道をふさぐため、PR の差分に次の変更があれば
// fail させる。正しい理由でテストを変えるときは、人が PR に承認ラベルを付けて通す。
//   - spec ファイルの削除、tests/e2e の spec 以外への移動
//   - tests/e2e の .ts で skip / fixme / only / fail の呼び出しや test の別名定義が増える
//   - spec ファイル内の test 宣言の減少（削除・コメントアウト）
//   - playwright.config.ts の変更・移動・削除
//   - E2E を走らせる workflow（test.yml / visual-regression.yml）の移動・削除と、
//     job を止める行（if / continue-on-error）の変更
//   - package.json と workflow の `test:e2e` を含む行の削除・書き換え
//   - このガード自身（workflow / スクリプト / テスト）の変更
//
// skip と test 宣言は、base と head のファイル全体からコメントと文字列を除いて数え、比べる。
// 期待値の書き換え、データ駆動の test の配列から要素を消す変更、`if (false)` や早期 return で
// 中身を通らなくする変更は検知しない（[202] の「検知しないもの」）。
//
// 使い方（PR の差分を git のオブジェクトとして読むだけで、PR のコードは実行しない）:
//   node scripts/check-acceptance-guard.mjs <base-sha> <head-sha>
//   ACCEPTANCE_APPROVED=true のときは検知内容を出したうえで終了コード 0 にする（承認ラベル）
// 終了コード: 0 = 問題なし・承認済み / 1 = 検知あり / 2 = 引数エラー・差分を取得できない

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const APPROVAL_LABEL = 'acceptance-change-approved';

// ガード自身。同じ PR でガードを緩めて通す道をふさぐため、変更があれば承認を求める。
export const GUARD_FILES = [
  '.github/workflows/acceptance-guard.yml',
  'scripts/check-acceptance-guard.mjs',
  'tests/meta/acceptance-guard.test.ts',
];

// 変更・移動・削除のすべてを承認対象にするファイル（変更頻度が低く、E2E の対象選択を決める）
const LOCKED_FILES = ['playwright.config.ts'];

// E2E を走らせる workflow。Dependabot が action の版を上げるため行単位で見る
const E2E_WORKFLOWS = ['.github/workflows/test.yml', '.github/workflows/visual-regression.yml'];
const JOB_SWITCH_RE = /^\s*-?\s*(?:if|continue-on-error)\s*:/;

const SPEC_RE = /^tests\/e2e\/.+\.spec\.ts$/;
const E2E_TS_RE = /^tests\/e2e\/.+\.ts$/;
const WORKFLOW_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/;

// 受け手の名前を問わない .skip / .fixme / .only / .fail（test.skip / describe.skip /
// testInfo.skip() / info.skip() 等）と、test の別名定義（import { test as t } / const test = ...）
const SKIP_MARKER_RE =
  /\.(?:skip|fixme|only|fail)\b|\btest\s+as\s+[\w$]+|\b(?:const|let|var)\s+test\s*=/g;

// test( / test.only( / test.fail( 等の宣言。test.step( / test.describe( / foo.test( は数えない
const TEST_DECL_RE = /(?:^|[^.\w$])test(?:\.(?:only|fail|slow|skip|fixme))?\s*\(/g;

export const isSpec = (path) => SPEC_RE.test(path);

// コメントと '…' / "…" の文字列を空白に置き換える。テンプレートリテラルは ${} の中に
// コードを含むため残す。正規表現リテラルは区別しない（誤検知は承認ラベルで通す）
export function stripCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < source.length && source[j] !== c && source[j] !== '\n') {
        j += source[j] === '\\' ? 2 : 1;
      }
      out += ' ';
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const count = (source, re) => stripCommentsAndStrings(source ?? '').match(re)?.length ?? 0;
export const countTestDecls = (source) => count(source, TEST_DECL_RE);
export const countSkipMarkers = (source) => count(source, SKIP_MARKER_RE);

// `git diff --name-status -M` の出力 → [{ status, path, oldPath }]
export function parseNameStatus(text) {
  return text
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => {
      const [status, first, second] = line.split('\t');
      return second === undefined
        ? { status: status[0], path: first, oldPath: first }
        : { status: status[0], path: second, oldPath: first };
    });
}

// `git diff -U0` の出力 → [{ path, oldPath, deleted, added: string[], removed: string[] }]
// 見出し（---/+++）は hunk の外にしか出ないので、hunk の中の `+++` で始まる行は本文として扱う。
// 内容の変わらない rename やバイナリは ---/+++ が無いため、rename 行と diff --git 行から補う
export function parseUnifiedDiff(text) {
  const files = [];
  let current = null;
  let inHunk = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const header = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      current = {
        path: null,
        oldPath: null,
        headerOld: header?.[1] ?? null,
        headerNew: header?.[2] ?? null,
        deleted: false,
        added: [],
        removed: [],
      };
      files.push(current);
      inHunk = false;
      continue;
    }
    if (!current) continue;
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk) {
      if (line.startsWith('--- ')) current.oldPath = stripPrefix(line.slice(4), 'a/');
      else if (line.startsWith('+++ ')) current.path = stripPrefix(line.slice(4), 'b/');
      else if (line.startsWith('rename from ')) current.oldPath = line.slice('rename from '.length);
      else if (line.startsWith('rename to ')) current.path = line.slice('rename to '.length);
      else if (line.startsWith('deleted file mode ')) current.deleted = true;
      continue;
    }
    if (line.startsWith('+')) current.added.push(line.slice(1));
    else if (line.startsWith('-')) current.removed.push(line.slice(1));
  }
  return files.map(({ headerOld, headerNew, ...file }) => {
    const oldPath = file.oldPath ?? headerOld;
    const path = file.deleted ? oldPath : (file.path ?? headerNew ?? oldPath);
    return { ...file, path, oldPath: oldPath ?? path };
  });
}

function stripPrefix(raw, prefix) {
  if (raw === '/dev/null') return null;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

// 差分から違反を集める。contents は tests/e2e の .ts ごとの { before, after }（無いファイルは null）。
// 戻り値: [{ rule, path, detail }]
export function findViolations({ nameStatus, files, contents = {} }) {
  const violations = [];
  const push = (rule, path, detail) => violations.push({ rule, path, detail });

  for (const { status, path, oldPath } of nameStatus) {
    if (status === 'D' && isSpec(path)) {
      push('spec-deleted', path, '受け入れシナリオの spec を削除している');
    }
    if (status === 'R' && isSpec(oldPath) && !isSpec(path)) {
      push('spec-moved-out', oldPath, `tests/e2e の spec 以外（${path}）へ移動している`);
    }
    if (GUARD_FILES.includes(path) || GUARD_FILES.includes(oldPath)) {
      push('guard-changed', path, '受け入れシナリオのガード自身を変更している');
    }
    if (LOCKED_FILES.includes(path) || LOCKED_FILES.includes(oldPath)) {
      push('config-changed', oldPath, `E2E の設定ファイルを変更している（${status}）`);
    }
    if ((status === 'D' || status === 'R') && E2E_WORKFLOWS.includes(oldPath)) {
      push(
        'e2e-workflow-removed',
        oldPath,
        `E2E を走らせる workflow を削除・移動している（${path}）`
      );
    }
  }

  for (const [path, { before, after }] of Object.entries(contents)) {
    if (after === null) continue;
    const skipBefore = countSkipMarkers(before);
    const skipAfter = countSkipMarkers(after);
    if (skipAfter > skipBefore) {
      push(
        'skip-added',
        path,
        `skip / fixme / only / fail または test の別名が増えている（${skipBefore} → ${skipAfter}）`
      );
    }
    // 削除した spec は spec-deleted、spec 以外への移動は spec-moved-out で報告済み
    if (isSpec(path) && before !== null) {
      const declBefore = countTestDecls(before);
      const declAfter = countTestDecls(after);
      if (declAfter < declBefore) {
        push('test-removed', path, `test 宣言が減っている（${declBefore} → ${declAfter}）`);
      }
    }
  }

  for (const { path, added, removed } of files) {
    if (path === null) continue;
    if (E2E_WORKFLOWS.includes(path)) {
      for (const line of [...added, ...removed]) {
        if (JOB_SWITCH_RE.test(line)) {
          push('e2e-workflow-switch', path, `job / step の実行条件を変更: ${line.trim()}`);
        }
      }
    }
    if (path === 'package.json' || WORKFLOW_RE.test(path)) {
      for (const line of removed) {
        if (line.includes('test:e2e')) {
          push('e2e-command-changed', path, `test:e2e の行を削除・変更: ${line.trim()}`);
        }
      }
    }
  }
  return violations;
}

const SHA_RE = /^[0-9a-f]{40}$/;

function git(args) {
  // 外部 diff ドライバや textconv を使わず、差分は git のオブジェクトだけから作る
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function showFile(sha, path) {
  try {
    return git(['show', `${sha}:${path}`]);
  } catch {
    return null;
  }
}

export function collectDiff(base, head) {
  const range = `${base}...${head}`;
  const options = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '-M'];
  const nameStatus = parseNameStatus(git([...options, '--name-status', range]));
  const mergeBase = git(['merge-base', base, head]).trim();
  const contents = {};
  for (const { status, path, oldPath } of nameStatus) {
    if (status === 'D' || !E2E_TS_RE.test(path)) continue;
    contents[path] = {
      before: showFile(mergeBase, status === 'A' ? path : oldPath),
      after: showFile(head, path),
    };
  }
  return { nameStatus, files: parseUnifiedDiff(git([...options, '-U0', range])), contents };
}

// workflow command の仕様どおりにエスケープする（PR 由来のパスと行を注釈に入れるため）
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function main() {
  const [base, head] = process.argv.slice(2);
  if (!SHA_RE.test(base ?? '') || !SHA_RE.test(head ?? '')) {
    console.log('使い方: node scripts/check-acceptance-guard.mjs <base-sha 40桁> <head-sha 40桁>');
    process.exit(2);
  }
  const approved = process.env.ACCEPTANCE_APPROVED === 'true';
  const annotate = process.env.GITHUB_ACTIONS === 'true';

  let violations;
  try {
    violations = findViolations(collectDiff(base, head));
  } catch (error) {
    console.log(`NG 差分を取得できない: ${error.message}`);
    if (approved) {
      console.log(`承認ラベル（${APPROVAL_LABEL}）があるため通す`);
      process.exit(0);
    }
    process.exit(2);
  }

  if (violations.length === 0) {
    console.log('OK: 受け入れシナリオの削除・skip・ガードの変更はない');
    return;
  }
  for (const v of violations) {
    const message = `[${v.rule}] ${v.detail}`;
    if (annotate) {
      const level = approved ? 'warning' : 'error';
      console.log(`::${level} file=${escapeProperty(v.path)}::${escapeData(message)}`);
    } else {
      console.log(`${approved ? 'WARN' : 'NG'} ${v.path}: ${message}`);
    }
  }
  if (approved) {
    console.log(`承認ラベル（${APPROVAL_LABEL}）があるため通す（${violations.length} 件）`);
    return;
  }
  console.log(
    `受け入れシナリオを変える変更が ${violations.length} 件ある。` +
      `正しい理由で変えるなら、人が PR に ${APPROVAL_LABEL} ラベルを付ける（エージェントは付けない）`
  );
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
