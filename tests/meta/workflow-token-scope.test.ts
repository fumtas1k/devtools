import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// GITHUB_TOKEN の書き込み権限と checkout の認証情報の残存を、必要な job に限定する。
// - workflow 直下の permissions に write を置かない（job レベルで必要な job にだけ付ける）
// - workflow 直下に permissions が無いなら、全 job に permissions を書く（リポジトリ既定の権限で動かさない）
// - actions/checkout は persist-credentials: false を明示する。checkout の認証情報で
//   `git push` する job だけを PERSIST_ALLOWED に列挙して例外にする
// 対象は .github/workflows/ のみ。composite action（.github/actions/）を足すときは別途検査する

const WORKFLOW_DIR = '.github/workflows';

/** `<workflow ファイル名>:<job id>` */
const PERSIST_ALLOWED = new Set(['vrt-cleanup.yml:cleanup']);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function grantsWrite(permissions: unknown): boolean {
  if (permissions === 'write-all') return true;
  const record = asRecord(permissions);
  return record !== null && Object.values(record).some((v) => v === 'write');
}

function collectTokenScopeViolations(fileName: string, workflowText: string): string[] {
  const workflow = asRecord(parse(workflowText));
  if (!workflow) return [`${fileName}: workflow document must be a mapping`];

  const violations: string[] = [];
  if (grantsWrite(workflow.permissions)) {
    violations.push(`${fileName}: top-level permissions must not grant write`);
  }

  for (const [jobId, jobValue] of Object.entries(asRecord(workflow.jobs) ?? {})) {
    const job = asRecord(jobValue);
    if (!('permissions' in workflow) && !(job && 'permissions' in job)) {
      violations.push(
        `${fileName}:${jobId}: permissions must be declared at top level or job level`
      );
    }
    const steps = job?.steps;
    for (const step of Array.isArray(steps) ? steps : []) {
      const record = asRecord(step);
      const uses = record?.uses;
      if (typeof uses !== 'string' || !uses.toLowerCase().startsWith('actions/checkout@')) continue;
      if (PERSIST_ALLOWED.has(`${fileName}:${jobId}`)) continue;
      if (asRecord(record?.with)?.['persist-credentials'] !== false) {
        violations.push(`${fileName}:${jobId}: checkout must set persist-credentials: false`);
      }
    }
  }
  return violations;
}

describe('collectTokenScopeViolations', () => {
  it('全 workflow に違反がない', () => {
    const files = readdirSync(WORKFLOW_DIR).filter((f) => /\.ya?ml$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((f) =>
      collectTokenScopeViolations(f, readFileSync(`${WORKFLOW_DIR}/${f}`, 'utf8'))
    );
    expect(violations).toEqual([]);
  });

  it('例外リストの job が実在する（rename で例外が空振りしない）', () => {
    for (const entry of PERSIST_ALLOWED) {
      const [fileName, jobId] = entry.split(':');
      const workflow = asRecord(parse(readFileSync(`${WORKFLOW_DIR}/${fileName}`, 'utf8')));
      expect(asRecord(workflow?.jobs)?.[jobId], entry).toBeTruthy();
    }
  });
});

describe('[陽性対照] collectTokenScopeViolations', () => {
  it('workflow 直下の write 権限を検出する', () => {
    const map = `
permissions:
  contents: write
jobs: {}
`;
    const all = `
permissions: write-all
jobs: {}
`;
    expect(collectTokenScopeViolations('x.yml', map)).toContain(
      'x.yml: top-level permissions must not grant write'
    );
    expect(collectTokenScopeViolations('x.yml', all)).toContain(
      'x.yml: top-level permissions must not grant write'
    );
  });

  it('permissions がどこにも無い job を検出する', () => {
    const workflow = `
jobs:
  scoped:
    permissions:
      contents: read
    steps: []
  unscoped:
    steps: []
`;
    expect(collectTokenScopeViolations('x.yml', workflow)).toEqual([
      'x.yml:unscoped: permissions must be declared at top level or job level',
    ]);
  });

  it('persist-credentials の指定漏れと true を検出する', () => {
    const workflow = `
permissions:
  contents: read
jobs:
  bare:
    steps:
      - uses: actions/checkout@v7
  explicit-true:
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: true
`;
    expect(collectTokenScopeViolations('x.yml', workflow)).toEqual([
      'x.yml:bare: checkout must set persist-credentials: false',
      'x.yml:explicit-true: checkout must set persist-credentials: false',
    ]);
  });

  it('例外は workflow と job の組で一致したときだけ効く', () => {
    const workflow = `
permissions:
  contents: read
jobs:
  cleanup:
    steps:
      - uses: actions/checkout@v7
`;
    expect(collectTokenScopeViolations('vrt-cleanup.yml', workflow)).toEqual([]);
    expect(collectTokenScopeViolations('other.yml', workflow)).toEqual([
      'other.yml:cleanup: checkout must set persist-credentials: false',
    ]);
  });
});
