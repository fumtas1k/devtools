import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  APPROVAL_LABEL,
  GUARD_FILES,
  countSkipMarkers,
  countTestDecls,
  parseUnifiedDiff,
} from '../../scripts/check-acceptance-guard.mjs';

// 受け入れシナリオ（tests/e2e）を守るガードの検証（docs/decisions.md [202]）。
// 陽性対照: 一時 git リポジトリで実際に違反するコミットを作り、本番と同じ CLI（git diff の
// 取得から判定まで）が exit 1 で検知することを確かめる。陰性対照は別の describe に分ける。

const SCRIPT = resolve('scripts/check-acceptance-guard.mjs');
const WORKFLOW_PATH = '.github/workflows/acceptance-guard.yml';

const BASE_SPEC = `import { test, expect } from '@playwright/test';

test.describe('base64', () => {
  test('エンコードできる', async ({ page }) => {
    await page.goto('/tools/base64');
    expect(1).toBe(1);
  });

  test('デコードできる', async ({ page }) => {
    await page.goto('/tools/base64');
    expect(2).toBe(2);
  });
});
`;

const BASE_FILES: Record<string, string> = {
  'tests/e2e/base64.spec.ts': BASE_SPEC,
  'tests/e2e/helpers.ts': 'export const wait = () => Promise.resolve();\n',
  'tests/e2e/base64.spec.ts-snapshots/base64.png': 'png\n',
  'playwright.config.ts':
    "export default {\n  testDir: './tests/e2e',\n  forbidOnly: true,\n  retries: 1,\n};\n",
  'package.json':
    '{\n  "scripts": {\n    "test": "vitest run",\n    "test:e2e": "playwright test"\n  }\n}\n',
  '.github/workflows/test.yml':
    'jobs:\n  e2e:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@aaaa # v7.0.1\n      - run: npm run test:e2e\n',
  'src/index.ts': 'export const answer = 42;\n',
  'scripts/check-acceptance-guard.mjs': '// guard\n',
};

let repo: string;
let baseSha: string;

function git(...args: string[]): string {
  const result = spawnSync(
    'git',
    ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    { cwd: repo, encoding: 'utf8' }
  );
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(path: string, content: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

const read = (path: string) => readFileSync(join(repo, path), 'utf8');

// base から枝を切って変更をコミットし、head の sha を返す
function commitChange(name: string, change: () => void): string {
  git('checkout', '-q', '-B', name, baseSha);
  change();
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', name);
  return git('rev-parse', 'HEAD');
}

function runGuard(head: string, env: Record<string, string> = {}) {
  const result = spawnSync('node', [SCRIPT, baseSha, head], {
    cwd: repo,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'acceptance-guard-'));
  git('init', '-q', '-b', 'develop');
  for (const [path, content] of Object.entries(BASE_FILES)) write(path, content);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  baseSha = git('rev-parse', 'HEAD');
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('陽性対照: 受け入れシナリオを弱める変更を CLI が exit 1 で検知する', () => {
  const cases: [string, string, () => void][] = [
    ['spec の削除', 'spec-deleted', () => rmSync(join(repo, 'tests/e2e/base64.spec.ts'))],
    [
      'spec を tests/e2e の外へ移動',
      'spec-moved-out',
      () => {
        mkdirSync(join(repo, 'tests/old'), { recursive: true });
        renameSync(join(repo, 'tests/e2e/base64.spec.ts'), join(repo, 'tests/old/base64.spec.ts'));
      },
    ],
    [
      'spec の拡張子を変えて対象外にする',
      'spec-moved-out',
      () =>
        renameSync(join(repo, 'tests/e2e/base64.spec.ts'), join(repo, 'tests/e2e/base64.ts.bak')),
    ],
    [
      'test.skip の追加',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("test('デコード", "test.skip('デコード")
        ),
    ],
    [
      'test.fixme の追加',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("test('デコード", "test.fixme('デコード")
        ),
    ],
    [
      'test.describe.skip の追加',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("test.describe('base64'", "test.describe.skip('base64'")
        ),
    ],
    [
      '本文中の条件付き test.skip(...) の追加',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            "    await page.goto('/tools/base64');\n    expect(2)",
            "    test.skip(true, 'flaky');\n    await page.goto('/tools/base64');\n    expect(2)"
          )
        ),
    ],
    [
      'testInfo.skip の追加',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            '    expect(2).toBe(2);',
            '    testInfo.skip();\n    expect(2).toBe(2);'
          )
        ),
    ],
    [
      'helper での test.fail の追加',
      'skip-added',
      () => write('tests/e2e/helpers.ts', `${BASE_FILES['tests/e2e/helpers.ts']}test.fail();\n`),
    ],
    [
      'test の削除',
      'test-removed',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(/\n {2}test\('デコードできる'[\s\S]*?\n {2}\}\);\n/, '\n')
        ),
    ],
    [
      'test をコメントアウト',
      'test-removed',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("  test('デコード", "  // test('デコード")
        ),
    ],
    [
      'playwright.config.ts に testIgnore を追加',
      'config-changed',
      () =>
        write(
          'playwright.config.ts',
          read('playwright.config.ts').replace(
            '  retries: 1,\n',
            "  retries: 1,\n  testIgnore: ['**/base64.spec.ts'],\n"
          )
        ),
    ],
    [
      'playwright.config.ts の forbidOnly を外す',
      'config-changed',
      () =>
        write(
          'playwright.config.ts',
          read('playwright.config.ts').replace('  forbidOnly: true,\n', '')
        ),
    ],
    [
      'package.json の test:e2e を無効化',
      'e2e-command-changed',
      () =>
        write(
          'package.json',
          read('package.json').replace('"playwright test"', '"playwright test || true"')
        ),
    ],
    [
      'workflow から test:e2e の実行を削除',
      'e2e-command-changed',
      () =>
        write(
          '.github/workflows/test.yml',
          read('.github/workflows/test.yml').replace('npm run test:e2e', 'echo skip')
        ),
    ],
    [
      'E2E の job に if: false を足す',
      'e2e-workflow-switch',
      () =>
        write(
          '.github/workflows/test.yml',
          read('.github/workflows/test.yml').replace(
            '    runs-on: ubuntu-latest\n',
            '    runs-on: ubuntu-latest\n    if: false\n'
          )
        ),
    ],
    [
      'E2E の step に continue-on-error を足す',
      'e2e-workflow-switch',
      () =>
        write(
          '.github/workflows/test.yml',
          read('.github/workflows/test.yml').replace(
            '      - run: npm run test:e2e\n',
            '      - run: npm run test:e2e\n        continue-on-error: true\n'
          )
        ),
    ],
    [
      'E2E の workflow を別名に移して止める',
      'e2e-workflow-removed',
      () =>
        renameSync(
          join(repo, '.github/workflows/test.yml'),
          join(repo, '.github/workflows/test.yml.off')
        ),
    ],
    [
      'playwright.config.ts の選択以外の設定変更（設定ファイルは全変更が対象）',
      'config-changed',
      () =>
        write(
          'playwright.config.ts',
          read('playwright.config.ts').replace('retries: 1', 'retries: 2')
        ),
    ],
    [
      'ブロックコメントで test を囲む（削除行なし）',
      'test-removed',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("  test('デコード", "  /*\n  test('デコード").replace(
            '    expect(2).toBe(2);\n  });\n',
            '    expect(2).toBe(2);\n  });\n  */\n'
          )
        ),
    ],
    [
      '行頭のコメントの後ろに test.skip を書く',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            '    expect(2).toBe(2);',
            '    /**/ test.skip();\n    expect(2).toBe(2);'
          )
        ),
    ],
    [
      'testInfo 以外の引数名での skip',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            "test('デコードできる', async ({ page }) => {",
            "test('デコードできる', async ({ page }, info) => {\n    info.skip();"
          )
        ),
    ],
    [
      'test を別名で import して差し替える',
      'skip-added',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            "import { test, expect } from '@playwright/test';",
            "import { test as t0, expect } from '@playwright/test';\nconst test = t0;"
          )
        ),
    ],
    [
      'ガードのスクリプトを変更',
      'guard-changed',
      () => write('scripts/check-acceptance-guard.mjs', '// guard disabled\nprocess.exit(0);\n'),
    ],
  ];

  it.each(cases)('%s → [%s]', (name, rule, change) => {
    const head = commitChange(`case-${rule}-${name.length}`, change);
    const { status, output } = runGuard(head);
    expect(status, output).toBe(1);
    expect(output).toContain(`[${rule}]`);
    expect(output).toContain(APPROVAL_LABEL);
  });

  it('GitHub Actions では違反を error 注釈で出す', () => {
    const head = commitChange('case-annotate', () =>
      rmSync(join(repo, 'tests/e2e/base64.spec.ts'))
    );
    const { status, output } = runGuard(head, { GITHUB_ACTIONS: 'true' });
    expect(status).toBe(1);
    expect(output).toContain('::error file=tests/e2e/base64.spec.ts::[spec-deleted]');
  });
});

describe('陰性対照: 受け入れシナリオを弱めない変更は通る', () => {
  const cases: [string, () => void][] = [
    ['関係のないソースの変更', () => write('src/index.ts', 'export const answer = 43;\n')],
    [
      'test の追加',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            '});\n\n  test(',
            "});\n\n  test('空文字を扱える', async ({ page }) => {\n    await page.goto('/');\n  });\n\n  test("
          )
        ),
    ],
    [
      'test 名と本文の書き換え（宣言数は同じ）',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace("test('デコードできる'", "test('Base64 をデコードできる'")
        ),
    ],
    ['新しい spec の追加', () => write('tests/e2e/uuid.spec.ts', BASE_SPEC)],
    [
      'tests/e2e の中での spec の rename',
      () =>
        renameSync(
          join(repo, 'tests/e2e/base64.spec.ts'),
          join(repo, 'tests/e2e/base64-tool.spec.ts')
        ),
    ],
    [
      'VRT の baseline 画像の削除',
      () => rmSync(join(repo, 'tests/e2e/base64.spec.ts-snapshots/base64.png')),
    ],
    [
      'Dependabot による action の版上げ（test.yml）',
      () =>
        write(
          '.github/workflows/test.yml',
          read('.github/workflows/test.yml').replace(
            'checkout@aaaa # v7.0.1',
            'checkout@bbbb # v7.0.2'
          )
        ),
    ],
    [
      'コメントや test 名の文字列に skip という語を書く',
      () =>
        write(
          'tests/e2e/base64.spec.ts',
          BASE_SPEC.replace(
            "test('デコードできる'",
            "// test.skip は使わない\n  test('test.skip を含む名前でもデコードできる'"
          )
        ),
    ],
    [
      'package.json の test:e2e 以外の script 追加',
      () =>
        write(
          'package.json',
          read('package.json').replace(
            '"test": "vitest run",',
            '"test": "vitest run",\n    "lint": "eslint ."'
          )
        ),
    ],
  ];

  it.each(cases)('%s', (name, change) => {
    const head = commitChange(`ok-${name.length}-${name.charCodeAt(0)}`, change);
    const { status, output } = runGuard(head);
    expect(status, output).toBe(0);
    expect(output).toContain('OK:');
  });
});

describe('承認ラベルと異常系', () => {
  it('承認ラベルがあれば検知内容を warning で出して exit 0', () => {
    const head = commitChange('approved', () => rmSync(join(repo, 'tests/e2e/base64.spec.ts')));
    const { status, output } = runGuard(head, {
      ACCEPTANCE_APPROVED: 'true',
      GITHUB_ACTIONS: 'true',
    });
    expect(status).toBe(0);
    expect(output).toContain('::warning file=tests/e2e/base64.spec.ts::[spec-deleted]');
  });

  it('ACCEPTANCE_APPROVED が true 以外なら承認扱いにしない', () => {
    const head = commitChange('not-approved', () => rmSync(join(repo, 'tests/e2e/base64.spec.ts')));
    expect(runGuard(head, { ACCEPTANCE_APPROVED: 'false' }).status).toBe(1);
    expect(runGuard(head, { ACCEPTANCE_APPROVED: 'TRUE' }).status).toBe(1);
  });

  it('40 桁の sha 以外の引数は exit 2', () => {
    const result = spawnSync('node', [SCRIPT, '--output=/tmp/x', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
  });

  it('head が手元に無い（取得できない）ときは安全側に倒して exit 2', () => {
    const { status, output } = runGuard('0'.repeat(40));
    expect(status).toBe(2);
    expect(output).toContain('差分を取得できない');
  });
});

describe('parseUnifiedDiff', () => {
  it('hunk の中の +++ で始まる行は本文として扱う', () => {
    const diff = [
      'diff --git a/tests/e2e/a.spec.ts b/tests/e2e/a.spec.ts',
      'index 1..2 100644',
      '--- a/tests/e2e/a.spec.ts',
      '+++ b/tests/e2e/a.spec.ts',
      '@@ -1,0 +2 @@',
      '+++i; test.skip();',
    ].join('\n');
    const [file] = parseUnifiedDiff(diff);
    expect(file.path).toBe('tests/e2e/a.spec.ts');
    expect(file.added).toEqual(['++i; test.skip();']);
  });
});

describe('countTestDecls / countSkipMarkers', () => {
  it('test.step / test.describe / foo.test( は test 宣言として数えない', () => {
    const source =
      "await test.step('x', async () => {});\ntest.describe('y', () => {});\nfoo.test(1);\n";
    expect(countTestDecls(source)).toBe(0);
    expect(countTestDecls("test('a', () => {});\ntest.only('b', () => {});\n")).toBe(2);
  });

  it('コメントと文字列の中は数えない', () => {
    const source =
      "// test('a')\n/* test.skip() */\nconst s = 'test.skip()';\nconst t = \"test('x')\";\n";
    expect(countTestDecls(source)).toBe(0);
    expect(countSkipMarkers(source)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// workflow の安全上の前提（PR のコードを実行せず、develop の版のスクリプトで判定する）を固定する（[203]）
// ---------------------------------------------------------------------------

type Doc = Record<string, unknown>;
const asRecord = (value: unknown): Doc | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Doc) : null;
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const EXPECTED_CHECKOUT_REF = 'develop';
const EXPECTED_RUN = 'node scripts/check-acceptance-guard.mjs "$(git rev-parse HEAD)" "$HEAD_SHA"';
const EXPECTED_ENV = {
  HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
  ACCEPTANCE_APPROVED: `\${{ contains(github.event.pull_request.labels.*.name, '${APPROVAL_LABEL}') }}`,
};

export function collectWorkflowViolations(workflowText: string): string[] {
  const parsed = asRecord(parse(workflowText));
  if (!parsed) return ['workflow document must be a mapping'];
  const violations: string[] = [];

  const on = asRecord(parsed.on);
  // pull_request_target は公開リポジトリで既定でブロックされ、startup_failure になる（[203]）
  if (Object.keys(on ?? {}).join(',') !== 'pull_request') {
    violations.push('must be triggered by pull_request only');
  }
  const branches = asRecord(on?.pull_request)?.branches;
  if (JSON.stringify(branches) !== JSON.stringify(['develop'])) {
    violations.push('pull_request must target develop only');
  }
  const types = asRecord(on?.pull_request)?.types;
  for (const type of ['opened', 'synchronize', 'reopened', 'edited', 'labeled', 'unlabeled']) {
    if (!Array.isArray(types) || !types.includes(type)) {
      violations.push(`pull_request types must include ${type}`);
    }
  }
  if (JSON.stringify(parsed.permissions) !== JSON.stringify({ contents: 'read' })) {
    violations.push('permissions must be exactly contents: read');
  }
  if (workflowText.includes('secrets.')) violations.push('must not reference secrets');

  const jobs = Object.values(asRecord(parsed.jobs) ?? {}).map(asRecord);
  if (jobs.length !== 1) violations.push('must have exactly one job');
  const steps = (Array.isArray(jobs[0]?.steps) ? jobs[0].steps : []).map(
    asRecord
  ) as (Doc | null)[];

  for (const step of steps) {
    const uses = str(step?.uses);
    const withArgs = asRecord(step?.with) ?? {};
    if (uses.startsWith('actions/checkout@')) {
      // 判定に使うスクリプトは実行時点の develop の版（PR 側の書き換えを効かせない）
      if (withArgs.ref !== EXPECTED_CHECKOUT_REF || 'repository' in withArgs) {
        violations.push('checkout must check out develop (PR のコードを取り出さない)');
      }
      if (withArgs['fetch-depth'] !== 0) {
        violations.push('checkout must set fetch-depth: 0 (PR の head を手元に置く)');
      }
      if (withArgs['persist-credentials'] !== false) {
        violations.push('checkout must set persist-credentials: false');
      }
    }
    if (uses.startsWith('actions/setup-node@') && 'cache' in withArgs) {
      violations.push('setup-node must not use cache');
    }
    const run = str(step?.run);
    if (run.includes('${{')) violations.push('run must not interpolate ${{ }}');
    if (/\bnpm\b|\bnpx\b/.test(run)) violations.push('run must not use npm / npx');
  }

  const guardSteps = steps.filter((step) => str(step?.run).includes('check-acceptance-guard'));
  if (guardSteps.length !== 1 || str(guardSteps[0]?.run).trim() !== EXPECTED_RUN) {
    violations.push('guard step must run exactly the expected command');
  }
  if (JSON.stringify(guardSteps[0]?.env) !== JSON.stringify(EXPECTED_ENV)) {
    violations.push('guard step env must match exactly');
  }
  return violations;
}

describe('acceptance-guard.yml', () => {
  const workflow = readFileSync(WORKFLOW_PATH, 'utf8');
  const mutate = (from: string, to: string): string => {
    if (!workflow.includes(from)) throw new Error(`mutation target not found: ${from}`);
    return workflow.replace(from, to);
  };

  it('安全上の前提をすべて満たす', () => {
    expect(collectWorkflowViolations(workflow)).toEqual([]);
  });

  it('ガード自身のファイルを GUARD_FILES で守っている', () => {
    expect(GUARD_FILES).toEqual(
      expect.arrayContaining([
        WORKFLOW_PATH,
        'scripts/check-acceptance-guard.mjs',
        'tests/meta/acceptance-guard.test.ts',
      ])
    );
  });

  it.each([
    [
      'pull_request_target に戻す（公開リポジトリでは起動しない）',
      mutate('  pull_request:\n', '  pull_request_target:\n'),
      'pull_request only',
    ],
    [
      'checkout で PR の head を取り出す（PR 側のスクリプトが動く）',
      mutate(
        '          ref: develop\n',
        '          ref: ${{ github.event.pull_request.head.sha }}\n'
      ),
      'must check out develop',
    ],
    [
      'checkout の ref を外す（マージコミット = PR 側の版が動く）',
      mutate('          ref: develop\n', ''),
      'must check out develop',
    ],
    [
      'fetch-depth を外す（PR の head が手元に無くなる）',
      mutate('          fetch-depth: 0\n', ''),
      'fetch-depth: 0',
    ],
    [
      'setup-node で cache を使う',
      mutate(
        '          node-version-file: .node-version\n',
        '          node-version-file: .node-version\n          cache: npm\n'
      ),
      'must not use cache',
    ],
    [
      'unlabeled を外す（ラベルを外しても再判定しない）',
      mutate(', labeled, unlabeled]', ', labeled]'),
      'must include unlabeled',
    ],
    ['権限を広げる', mutate('  contents: read\n', '  contents: write\n'), 'permissions'],
    [
      'ガードを無効化（|| true）',
      mutate(EXPECTED_RUN, `${EXPECTED_RUN} || true`),
      'expected command',
    ],
    ['承認ラベル名を変える', mutate(`'${APPROVAL_LABEL}'`, "'skip-guard'"), 'env must match'],
    [
      'npm ci を足す',
      mutate(
        '      - name: 受け入れシナリオ',
        '      - run: npm ci\n\n      - name: 受け入れシナリオ'
      ),
      'npm / npx',
    ],
  ])('陽性対照: %s を検知する', (_name, mutated, expected) => {
    expect(collectWorkflowViolations(mutated).join('\n')).toContain(expected);
  });
});
