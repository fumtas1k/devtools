import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// dependabot-auto-merge.yml / security-release-pr.yml の安全上の前提を固定する meta テスト
// （docs/decisions.md [132]）。どれか 1 つが崩れると、Dependabot 以外の push や
// 公開直後の版が develop へ自動で入りうる。条件式とガードの実行行は、`|| true` 等の
// 付け足しで無効化されないよう完全一致で比較する。

const AUTO_MERGE_PATH = '.github/workflows/dependabot-auto-merge.yml';
const RELEASE_PR_PATH = '.github/workflows/security-release-pr.yml';

const EXPECTED = {
  autoMergeJobIf:
    "github.event.pull_request.user.login == 'dependabot[bot]' && github.actor == 'dependabot[bot]' && startsWith(github.head_ref, 'dependabot/npm_and_yarn/')",
  revokeJobIf:
    "github.event.pull_request.user.login == 'dependabot[bot]' && github.actor != 'dependabot[bot]'",
  mergeStepIf: "steps.decide.outputs.reason == '' && steps.release-age.outcome == 'success'",
  guardLine:
    'node scripts/check-lockfile-release-age.mjs "$RUNNER_TEMP/base-lock.json" "$RUNNER_TEMP/head-lock.json" --allow "$ALLOWED_VERSIONS" --min-days 7',
  alertLine:
    'elif [ "$ALERT_STATE" != "OPEN" ] || [[ ! "$GHSA_ID" =~ ^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$ ]]; then',
  fileInputLine: 'changed=$(gh pr diff "$PR_URL" --name-only)',
  fileCheckLine:
    "unexpected=$(printf '%s\\n' \"$changed\" | grep -vxE 'package(-lock)?\\.json' || true)",
  baseRef: '${{ github.event.pull_request.base.sha }}',
  releaseJobIf: "contains(github.event.head_commit.message, 'GHSA-')",
  appToken: '${{ steps.token.outputs.token }}',
};

type Doc = Record<string, unknown>;

function asRecord(value: unknown): Doc | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Doc)
    : null;
}

function getSteps(job: Doc | null): Doc[] {
  return Array.isArray(job?.steps)
    ? job.steps.map(asRecord).filter((s): s is Doc => s !== null)
    : [];
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

// コメント行を除いた、実行される行だけを返す
const executableLines = (run: unknown): string[] =>
  str(run)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

// run: や github-script の script: に ${{ }} を直接埋め込むと、PR 由来の文字列
// （依存名・タイトル等）でスクリプトを注入されうる
function collectInterpolations(steps: Doc[], label: string): string[] {
  return steps
    .filter(
      (step) => str(step.run).includes('${{') || str(asRecord(step.with)?.script).includes('${{')
    )
    .map((step) => `${label}: script must not interpolate \${{ }} (step: ${str(step.name)})`);
}

const indexOf = (steps: Doc[], predicate: (step: Doc) => boolean) => steps.findIndex(predicate);

export function collectAutoMergeViolations(workflowText: string): string[] {
  const parsed = asRecord(parse(workflowText));
  if (!parsed) return ['workflow document must be a mapping'];
  const violations: string[] = [];

  if (Object.keys(asRecord(parsed.on) ?? {}).join(',') !== 'pull_request') {
    violations.push('auto-merge must be triggered by pull_request only');
  }

  const jobs = asRecord(parsed.jobs);
  const revoke = asRecord(jobs?.['revoke-on-foreign-push']);
  if (str(revoke?.if) !== EXPECTED.revokeJobIf) {
    violations.push('revoke-on-foreign-push job if must match exactly');
  }
  if (
    !getSteps(revoke).some((s) =>
      executableLines(s.run).includes('gh pr merge "$PR_URL" --disable-auto')
    )
  ) {
    violations.push('revoke-on-foreign-push job must disable auto-merge');
  }

  const job = asRecord(jobs?.['auto-merge']);
  if (str(job?.if) !== EXPECTED.autoMergeJobIf) {
    violations.push('auto-merge job if must match exactly');
  }

  const steps = getSteps(job);
  violations.push(...collectInterpolations(steps, 'auto-merge'));
  for (const s of getSteps(revoke)) {
    if (str(s.run).includes('${{')) violations.push('revoke: script must not interpolate ${{ }}');
  }

  // 順序: 変更ファイルの確認 → トークン発行 → auto-merge の解除 → 評価
  const fileCheck = indexOf(steps, (s) => executableLines(s.run).includes(EXPECTED.fileCheckLine));
  const writeToken = indexOf(steps, (s) => s.id === 'write-token');
  const firstTokenStep = indexOf(steps, (s) =>
    str(s.uses).startsWith('actions/create-github-app-token@')
  );
  const disableBeforeEval = indexOf(
    steps,
    (s) =>
      str(s.name) === '評価の前に auto-merge を解除' &&
      executableLines(s.run).includes('gh pr merge "$PR_URL" --disable-auto')
  );
  const meta = indexOf(steps, (s) => s.id === 'meta');
  if (
    fileCheck === -1 ||
    fileCheck > firstTokenStep ||
    !executableLines(steps[fileCheck].run).includes(EXPECTED.fileInputLine)
  ) {
    violations.push('changed files must be checked before any App token is issued');
  }
  if (disableBeforeEval === -1 || disableBeforeEval < writeToken || disableBeforeEval > meta) {
    violations.push('auto-merge must be disabled after the write token and before evaluation');
  }

  const decide = steps.find((s) => s.id === 'decide');
  if (!executableLines(decide?.run).includes(EXPECTED.alertLine)) {
    violations.push('decide step must require an OPEN alert with a valid GHSA ID');
  }

  for (const checkout of steps.filter((s) => str(s.uses).startsWith('actions/checkout@'))) {
    if (str(asRecord(checkout.with)?.ref) !== EXPECTED.baseRef) {
      violations.push('every checkout must use the base sha');
    }
  }

  const releaseAgeIndex = indexOf(steps, (s) => s.id === 'release-age');
  const releaseAge = steps[releaseAgeIndex];
  if (executableLines(releaseAge?.run).at(-1) !== EXPECTED.guardLine) {
    violations.push('release-age step must end with the exact guard command');
  }
  if (releaseAge && 'continue-on-error' in releaseAge) {
    violations.push('release-age step must not use continue-on-error');
  }

  const mergeIndex = indexOf(steps, (s) =>
    executableLines(s.run).some((line) => line.startsWith('gh pr merge "$PR_URL" --auto'))
  );
  if (mergeIndex === -1) {
    violations.push('auto-merge step must run gh pr merge --auto');
  } else {
    const merge = steps[mergeIndex];
    if (str(merge.if) !== EXPECTED.mergeStepIf) violations.push('merge step if must match exactly');
    const lines = executableLines(merge.run);
    const rulesetCheck = lines.findIndex((l) => l.includes('rules/branches/develop'));
    const mergeLine = lines.findIndex((l) => l.startsWith('gh pr merge "$PR_URL" --auto'));
    // required checks が無い develop で --auto すると CI を待たずにマージされうる
    if (rulesetCheck === -1 || rulesetCheck > mergeLine) {
      violations.push('merge step must verify develop required status checks before gh pr merge');
    }
    if (!lines[mergeLine].includes('--match-head-commit "$HEAD_SHA"')) {
      violations.push('merge must pin the evaluated head with --match-head-commit');
    }
    if (releaseAgeIndex === -1 || releaseAgeIndex > mergeIndex) {
      violations.push('release-age step must run before the merge step');
    }
  }

  return violations;
}

export function collectReleasePrViolations(workflowText: string): string[] {
  const parsed = asRecord(parse(workflowText));
  if (!parsed) return ['workflow document must be a mapping'];
  const violations: string[] = [];
  const job = asRecord(asRecord(parsed.jobs)?.['create-release-pr']);
  if (str(job?.if) !== EXPECTED.releaseJobIf) {
    violations.push('create-release-pr job if must match exactly');
  }
  const steps = getSteps(job);
  violations.push(...collectInterpolations(steps, 'release-pr'));

  const createStep = steps.find((s) => str(s.run).includes('gh pr create'));
  // GITHUB_TOKEN で作ると pull_request 起動の workflow が release PR で走らない
  if (str(asRecord(createStep?.env)?.GH_TOKEN) !== EXPECTED.appToken) {
    violations.push('release PR must be created with the GitHub App token');
  }
  return violations;
}

const autoMerge = readFileSync(AUTO_MERGE_PATH, 'utf8');
const releasePr = readFileSync(RELEASE_PR_PATH, 'utf8');

describe('security automation workflows', () => {
  it('dependabot-auto-merge.yml には違反がない', () => {
    expect(collectAutoMergeViolations(autoMerge)).toEqual([]);
  });

  it('security-release-pr.yml には違反がない', () => {
    expect(collectReleasePrViolations(releasePr)).toEqual([]);
  });
});

describe('[陽性対照] security automation workflows', () => {
  // 置換元が見つからないと無変更の workflow で検査して空回りするため、その場で落とす
  const mutate = (source: string, from: string, to: string): string => {
    if (!source.includes(from)) throw new Error(`mutation target not found: ${from}`);
    return source.replace(from, to);
  };
  const guard = `          ${EXPECTED.guardLine}\n`;
  const mergeIf = `        if: ${EXPECTED.mergeStepIf}\n`;
  const autoMergeIf = `    if: ${EXPECTED.autoMergeJobIf}\n`;

  it.each([
    [
      'pull_request_target に変更',
      mutate(autoMerge, '  pull_request:\n', '  pull_request_target:\n'),
      'auto-merge must be triggered by pull_request only',
    ],
    [
      'actor の確認を削除',
      mutate(autoMerge, " && github.actor == 'dependabot[bot]' && startsWith", ' && startsWith'),
      'auto-merge job if must match exactly',
    ],
    [
      'job の if に || true',
      mutate(autoMerge, autoMergeIf, `    if: ${EXPECTED.autoMergeJobIf} || true\n`),
      'auto-merge job if must match exactly',
    ],
    [
      'npm ブランチの限定を削除',
      mutate(autoMerge, " && startsWith(github.head_ref, 'dependabot/npm_and_yarn/')", ''),
      'auto-merge job if must match exactly',
    ],
    [
      'foreign push の解除 job の条件を変更',
      mutate(
        autoMerge,
        "&& github.actor != 'dependabot[bot]'",
        "&& github.actor == 'dependabot[bot]'"
      ),
      'revoke-on-foreign-push job if must match exactly',
    ],
    [
      'run に ${{ }} を直接埋め込む',
      mutate(
        autoMerge,
        '          scope=deps\n',
        '          scope=deps\n          echo "${{ steps.meta.outputs.dependency-names }}"\n'
      ),
      'auto-merge: script must not interpolate ${{ }} (step: 日本語の squash 件名で auto-merge を有効化)',
    ],
    [
      'github-script の script に ${{ }} を埋め込む',
      mutate(
        autoMerge,
        '      - name: 自動マージの条件を判定\n',
        '      - name: github-script\n        uses: actions/github-script@v8\n        with:\n          script: console.log("${{ github.event.pull_request.title }}")\n\n      - name: 自動マージの条件を判定\n'
      ),
      'auto-merge: script must not interpolate ${{ }} (step: github-script)',
    ],
    [
      'ガード行に || true',
      mutate(autoMerge, guard, `          ${EXPECTED.guardLine} || true\n`),
      'release-age step must end with the exact guard command',
    ],
    [
      '--min-days 0 に変更',
      mutate(autoMerge, '--min-days 7\n', '--min-days 0\n'),
      'release-age step must end with the exact guard command',
    ],
    [
      'ガードを continue-on-error にする',
      mutate(
        autoMerge,
        '        id: release-age\n',
        '        id: release-age\n        continue-on-error: true\n'
      ),
      'release-age step must not use continue-on-error',
    ],
    [
      'マージ step の if に || true',
      mutate(autoMerge, mergeIf, `        if: ${EXPECTED.mergeStepIf} || true\n`),
      'merge step if must match exactly',
    ],
    [
      'マージ step の if を !cancelled() で包む',
      mutate(
        autoMerge,
        mergeIf,
        `        if: \${{ !cancelled() && (steps.decide.outputs.reason == '' || steps.release-age.outcome == 'success') }}\n`
      ),
      'merge step if must match exactly',
    ],
    [
      'alert の判定を無効化',
      mutate(autoMerge, EXPECTED.alertLine, 'elif false; then'),
      'decide step must require an OPEN alert with a valid GHSA ID',
    ],
    [
      'PR head を checkout する step を足す',
      mutate(
        autoMerge,
        // 置換位置は step 名で決める（action の版に依存すると Dependabot の更新で空回りする）
        '      - name: lockfile に入った公開直後の版を検出\n',
        '      - uses: actions/checkout@v6\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n\n      - name: lockfile に入った公開直後の版を検出\n'
      ),
      'every checkout must use the base sha',
    ],
    [
      'develop の required checks の確認を削除',
      mutate(autoMerge, 'rules/branches/develop', 'rules/branches/main'),
      'merge step must verify develop required status checks before gh pr merge',
    ],
    [
      '--match-head-commit を削除',
      mutate(autoMerge, ' --match-head-commit "$HEAD_SHA"', ''),
      'merge must pin the evaluated head with --match-head-commit',
    ],
    [
      '評価前の auto-merge 解除を削除',
      mutate(
        autoMerge,
        '      - name: 評価の前に auto-merge を解除\n',
        '      - name: 何もしない\n'
      ),
      'auto-merge must be disabled after the write token and before evaluation',
    ],
    [
      '変更ファイルの確認を削除',
      mutate(autoMerge, EXPECTED.fileCheckLine, 'unexpected=""'),
      'changed files must be checked before any App token is issued',
    ],
  ])('auto-merge: %s を検出する', (_label, workflow, expected) => {
    expect(collectAutoMergeViolations(workflow)).toContain(expected);
  });

  it.each([
    [
      'GITHUB_TOKEN で PR を作る',
      mutate(
        releasePr,
        'GH_TOKEN: ${{ steps.token.outputs.token }}',
        'GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}'
      ),
      'release PR must be created with the GitHub App token',
    ],
    [
      'job の if を true にする',
      mutate(releasePr, `if: ${EXPECTED.releaseJobIf}`, 'if: true'),
      'create-release-pr job if must match exactly',
    ],
  ])('release-pr: %s を検出する', (_label, workflow, expected) => {
    expect(collectReleasePrViolations(workflow)).toContain(expected);
  });
});

describe('Dependabot の通常更新（パッチ・マイナー）', () => {
  const jobs = asRecord(asRecord(parse(autoMerge))?.jobs);
  const steps = getSteps(asRecord(jobs?.['auto-merge']));
  const policy = str(steps.find((s) => s.id === 'update-policy')?.run);
  type Dep = {
    dependencyName: unknown;
    dependencyType: string;
    updateType: string;
    prevVersion: unknown;
    newVersion: unknown;
  };
  const dep = (overrides: Partial<Dep> = {}): Dep => ({
    dependencyName: 'papaparse',
    dependencyType: 'direct:production',
    updateType: 'version-update:semver-patch',
    prevVersion: '5.7.1',
    newVersion: '5.7.2',
    ...overrides,
  });
  const defaults = {
    GITHUB_REPOSITORY: 'owner/repo',
    HEAD_REPO: 'owner/repo',
    BASE_REF: 'develop',
    PACKAGE_ECOSYSTEM: 'npm_and_yarn',
    ALERT_STATE: '',
    GHSA_ID: '',
    UPDATED_DEPENDENCIES_JSON: JSON.stringify([dep()]),
  };
  function check(patch: Partial<Record<keyof typeof defaults, string>> = {}) {
    expect(policy).not.toBe('');
    const temp = mkdtempSync(join(tmpdir(), 'devtools-update-policy-'));
    const output = join(temp, 'output');
    try {
      writeFileSync(output, '');
      const result = spawnSync('bash', ['-c', policy], {
        env: { ...process.env, ...defaults, ...patch, GITHUB_OUTPUT: output },
        encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
      return readFileSync(output, 'utf8');
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const deps = (...list: Dep[]) => ({ UPDATED_DEPENDENCIES_JSON: JSON.stringify(list) });

  it.each([
    ['本番依存のパッチ', deps(dep())],
    [
      '開発依存のマイナー',
      deps(
        dep({
          dependencyName: 'vitest',
          dependencyType: 'direct:development',
          updateType: 'version-update:semver-minor',
          prevVersion: '5.0.5',
          newVersion: '5.1.0',
        })
      ),
    ],
    [
      '型定義と一緒に上がる 2 パッケージ',
      deps(
        dep(),
        dep({ dependencyName: '@types/papaparse', prevVersion: '5.5.2', newVersion: '5.5.3' })
      ),
    ],
    ['0.x のパッチ', deps(dep({ prevVersion: '0.16.0', newVersion: '0.16.1' }))],
    ['桁が増えるマイナー', deps(dep({ prevVersion: '1.9.0', newVersion: '1.10.0' }))],
  ])('%s を許可する', (_label, patch) => {
    expect(check(patch)).toBe('eligible=true\n');
  });

  it.each([
    ['main 向け', { BASE_REF: 'main' }, 'develop 以外'],
    ['fork', { HEAD_REPO: 'outside/repo' }, 'fork'],
    ['github-actions', { PACKAGE_ECOSYSTEM: 'github_actions' }, 'npm 以外'],
    ['メジャー', deps(dep({ updateType: 'version-update:semver-major' })), 'パッチ・マイナー以外'],
    [
      'update-type を偽ったメジャー',
      deps(dep({ updateType: 'version-update:semver-minor', newVersion: '6.0.0' })),
      'メジャー更新',
    ],
    ['update-type なし', deps(dep({ updateType: '' })), 'パッチ・マイナー以外'],
    [
      '0.x のマイナー',
      deps(
        dep({
          updateType: 'version-update:semver-minor',
          prevVersion: '0.16.0',
          newVersion: '0.17.0',
        })
      ),
      '0.x のマイナー',
    ],
    ['0.0.x', deps(dep({ prevVersion: '0.0.1', newVersion: '0.0.2' })), '0.0.x'],
    ['プレリリース', deps(dep({ newVersion: '5.7.2-rc.1' })), '安定版'],
    ['版が null', deps(dep({ prevVersion: null })), '安定版'],
    ['同じ版', deps(dep({ newVersion: '5.7.1' })), '新しくない'],
    ['ダウングレード', deps(dep({ newVersion: '5.7.0' })), '新しくない'],
    ['Playwright', deps(dep({ dependencyName: '@playwright/test' })), '対象外'],
    ['Vite', deps(dep({ dependencyName: 'vite' })), '対象外'],
    ['推移的依存', deps(dep({ dependencyType: 'indirect' })), '直接依存ではない'],
    ['想定外の名前', deps(dep({ dependencyName: 'x\nreason=ok' })), 'パッケージ名が想定外'],
    ['名前が文字列でない', deps(dep({ dependencyName: 1 })), 'パッケージ名が想定外'],
    [
      '2 つ目だけ対象外',
      deps(dep(), dep({ dependencyName: '@types/papaparse', newVersion: '6.0.0' })),
      '@types/papaparse',
    ],
    ['重複', deps(dep(), dep()), '重複'],
    ['空', { UPDATED_DEPENDENCIES_JSON: '[]' }, '取得できない'],
    ['JSON でない', { UPDATED_DEPENDENCIES_JSON: 'not json' }, '解析できない'],
  ])('対象外（%s）は理由を残して CI やマージに進めない', (_label, patch, reason) => {
    const output = check(patch as Partial<Record<keyof typeof defaults, string>>);
    expect(output).not.toContain('eligible=true');
    expect(output.startsWith('reason=')).toBe(true);
    expect(output).toContain(reason);
    expect(output.trim().split('\n')).toHaveLength(1);
  });

  it.each([{ ALERT_STATE: 'OPEN' }, { GHSA_ID: 'GHSA-2345-6789-cfgh' }])(
    'security update（%j）はこの経路に入らず、decide の理由を使う',
    (patch) => {
      expect(check(patch)).toBe('');
    }
  );

  it('対象外の名前は Playwright 系と Vite だけ', () => {
    const line = policy.split('\n').find((l) => l.includes('dependencyName | IN('));
    const names = [
      ...(line
        ?.split('IN(')[1]
        ?.split(')')[0]
        ?.matchAll(/"([^"]+)"/g) ?? []),
    ].map((m) => m[1]);
    expect(names).toEqual(['@playwright/test', 'playwright', 'playwright-core', 'vite']);
  });

  type Fixture =
    | 'matching'
    | 'production-multi'
    | 'multi-second-mismatch'
    | 'transitive-change'
    | 'wrong-old-version'
    | 'target-not-changed'
    | 'unrelated-script'
    | 'new-root-dependency'
    | 'wrong-section';
  it.each<[Fixture, number]>([
    ['matching', 0],
    ['production-multi', 0],
    ['multi-second-mismatch', 1],
    ['transitive-change', 0],
    ['wrong-old-version', 1],
    ['target-not-changed', 1],
    ['unrelated-script', 1],
    ['new-root-dependency', 1],
    ['wrong-section', 1],
  ])('通常更新の lockfile / manifest 検証 (%s) は exit %i', (fixture, expected) => {
    const step = steps.find((candidate) => candidate.id === 'update-checks');
    const script = str(step?.run).split("node --input-type=module -e '")[1]?.split("'\n")[0];
    expect(script).toBeTruthy();
    const temp = mkdtempSync(join(tmpdir(), 'devtools-update-lock-'));
    const multi = fixture === 'production-multi' || fixture === 'multi-second-mismatch';
    const updated = multi
      ? [
          dep(),
          dep({ dependencyName: '@types/papaparse', prevVersion: '5.5.2', newVersion: '5.5.3' }),
        ]
      : [
          dep({
            dependencyName: 'prettier',
            dependencyType:
              fixture === 'wrong-section' ? 'direct:production' : 'direct:development',
            prevVersion: '3.9.8',
            newVersion: '3.9.9',
          }),
        ];
    const base: Record<string, Record<string, string>> = multi
      ? { dependencies: { papaparse: '5.7.1', '@types/papaparse': '5.5.2' } }
      : { devDependencies: { prettier: '3.9.8' } };
    const head: Record<string, Record<string, string>> = multi
      ? { dependencies: { papaparse: '5.7.2', '@types/papaparse': '5.5.3' } }
      : { devDependencies: { prettier: '3.9.9' } };
    const entries = (pkg: typeof base) =>
      Object.fromEntries(
        Object.values(pkg)
          .flatMap((section) => Object.entries(section))
          .map(([name, version]) => [`node_modules/${name}`, { version }])
      );
    const lock = (pkg: typeof base, extra = {}) => ({
      lockfileVersion: 3,
      packages: { '': pkg, ...entries(pkg), ...extra },
    });
    const headManifest =
      fixture === 'unrelated-script' ? { ...head, scripts: { test: 'other-command' } } : head;
    const headRoot =
      fixture === 'new-root-dependency'
        ? { devDependencies: { ...head.devDependencies, other: '1.0.0' } }
        : head;
    const headExtra: Partial<Record<Fixture, Record<string, { version: string }>>> = {
      'transitive-change': { 'node_modules/other': { version: '1.0.1' } },
      'target-not-changed': { 'node_modules/prettier': { version: '3.9.8' } },
      // 2 つ目の依存だけ lockfile が更新されていない
      'multi-second-mismatch': { 'node_modules/@types/papaparse': { version: '5.5.2' } },
    };
    try {
      const files = {
        'base-package.json': base,
        'head-package.json': headManifest,
        'base-lock.json':
          fixture === 'wrong-old-version'
            ? lock(base, { 'node_modules/prettier': { version: '3.8.8' } })
            : lock(base),
        'head-lock.json': lock(headRoot, headExtra[fixture] ?? {}),
      };
      for (const [path, data] of Object.entries(files)) {
        writeFileSync(join(temp, path), JSON.stringify(data));
      }
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', script ?? ''], {
        encoding: 'utf8',
        env: {
          ...process.env,
          RUNNER_TEMP: temp,
          UPDATED_DEPENDENCIES_JSON: JSON.stringify(updated),
        },
      });
      expect(result.status, result.stdout + result.stderr).toBe(expected);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('通常更新のマージは公開日ガードと同じ head の6種CIを通す', () => {
    const checks = steps.find((step) => step.id === 'update-checks');
    expect(checks?.if).toBe(
      "steps.update-policy.outputs.eligible == 'true' && steps.release-age.outcome == 'success'"
    );
    for (const file of [
      'test',
      'visual-regression',
      'codeql',
      'security-audit',
      'codex-rules-smoke',
      'acceptance-guard',
    ]) {
      expect(str(checks?.run)).toContain(`".github/workflows/${file}.yml"`);
    }
    expect(str(checks?.run)).toContain('.head_sha == $head');
    const merge = steps.find((step) => step.name === '通常更新を develop へ squash マージする');
    expect(merge?.if).toBe("steps.update-checks.outputs.passed == 'true'");
    expect(str(merge?.run)).toContain('.base.ref == "develop"');
    expect(str(merge?.run)).toContain('--match-head-commit "$HEAD_SHA"');
    expect(str(merge?.run)).not.toContain('--auto');
  });

  it('公開日ガードは通常更新でも advisory の例外を持たない', () => {
    const patched = steps.find((step) => step.id === 'patched');
    expect(patched?.if).toBe("steps.decide.outputs.reason == ''");
  });
});

describe('自動マージしない理由のコメント', () => {
  const jobs = asRecord(asRecord(parse(autoMerge))?.jobs);
  const step = getSteps(asRecord(jobs?.['auto-merge'])).find(
    (s) => s.name === '自動マージしない理由をコメント'
  );

  // gh を差し替え、投稿されるはずの本文を読み取る
  function comment(env: Record<string, string>) {
    const temp = mkdtempSync(join(tmpdir(), 'devtools-comment-'));
    try {
      writeFileSync(
        join(temp, 'gh'),
        '#!/bin/bash\nwhile [ $# -gt 0 ]; do [ "$1" = --body-file ] && cp "$2" "$RUNNER_TEMP/posted"; shift; done\n',
        { mode: 0o755 }
      );
      const result = spawnSync('bash', ['-c', str(step?.run)], {
        env: {
          ...process.env,
          PATH: `${temp}:${process.env.PATH}`,
          RUNNER_TEMP: temp,
          PR_URL: 'https://example.invalid/pr/1',
          HEAD_SHA: 'abc',
          REASON: '',
          UPDATE_REASON: '',
          UPDATE_POLICY: '',
          UPDATE_ELIGIBLE: '',
          RELEASE_AGE: '',
          ...env,
        },
        encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(0);
      return readFileSync(join(temp, 'posted'), 'utf8');
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const alertReason = 'OPEN の Dependabot alert に対応する security update ではない';

  it.each([
    [
      '通常更新の対象外',
      { REASON: alertReason, UPDATE_POLICY: 'success', UPDATE_REASON: 'astro はメジャー更新' },
      'astro はメジャー更新',
    ],
    [
      '通常更新の判定が異常終了',
      { REASON: alertReason, UPDATE_POLICY: 'failure' },
      '通常更新の判定に失敗した',
    ],
    [
      '通常更新の公開日ガードで fail',
      { REASON: alertReason, UPDATE_ELIGIBLE: 'true', RELEASE_AGE: 'failure' },
      'lockfile の確認で fail',
    ],
    [
      '通常更新の差分・CI で止まった',
      { REASON: alertReason, UPDATE_ELIGIBLE: 'true', RELEASE_AGE: 'success' },
      '通常更新の差分または CI',
    ],
    ['security update の公開日ガードで fail', { RELEASE_AGE: 'failure' }, 'lockfile の確認で fail'],
    ['security update の対象外', { REASON: 'semver-major の更新' }, 'semver-major の更新'],
  ])('%s', (_label, env, expected) => {
    expect(comment(env)).toContain(`- 理由: ${expected}`);
  });
});
