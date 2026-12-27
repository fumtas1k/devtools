import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// #1041: baseline の生成（依存コードを動かす）と push（書き込み token を持つ）を別 job に分ける。
// - 書き込み権限を持つ job は push-baseline だけ
// - push-baseline は npm / npx / node / playwright を動かさない
// - どちらの job もブランチからの起動に限る（タグ名のブランチを作らない）

const WORKFLOW_PATH = '.github/workflows/update-visual-baseline.yml';
const PUSH_JOB = 'push-baseline';
const DEPENDENCY_RUNNERS = /\b(npm|npx|node|pnpm|yarn|playwright)\b/;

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

function collectSplitViolations(workflowText: string): string[] {
  const workflow = asRecord(parse(workflowText));
  const jobs = asRecord(workflow?.jobs) ?? {};
  const violations: string[] = [];
  if (!asRecord(jobs[PUSH_JOB])) violations.push(`${PUSH_JOB} job is missing`);

  for (const [jobId, jobValue] of Object.entries(jobs)) {
    const job = asRecord(jobValue);
    if (jobId !== PUSH_JOB && grantsWrite(job?.permissions)) {
      violations.push(`${jobId}: only ${PUSH_JOB} may grant write`);
    }
    const condition = typeof job?.if === 'string' ? job.if : '';
    if (!condition.includes("github.ref_type == 'branch'")) {
      violations.push(`${jobId}: must run only from a branch`);
    }
    if (jobId !== PUSH_JOB) continue;
    const steps = Array.isArray(job?.steps) ? job.steps : [];
    for (const step of steps) {
      const run = asRecord(step)?.run;
      if (typeof run === 'string' && DEPENDENCY_RUNNERS.test(run)) {
        violations.push(`${jobId}: must not run dependency code (${run.split('\n')[0]})`);
      }
    }
  }
  return violations;
}

describe('update-visual-baseline の job 分割（#1041）', () => {
  it('現行の workflow に違反がない', () => {
    expect(collectSplitViolations(readFileSync(WORKFLOW_PATH, 'utf8'))).toEqual([]);
  });
});

describe('[陽性対照] collectSplitViolations', () => {
  it('生成 job の書き込み権限・push job での npm・ブランチ条件の欠落を検出する', () => {
    const workflow = `
jobs:
  update-baseline:
    if: github.ref != 'refs/heads/main'
    permissions:
      contents: write
    steps: []
  push-baseline:
    if: github.ref_type == 'branch'
    permissions:
      contents: write
    steps:
      - run: npm ci
`;
    expect(collectSplitViolations(workflow)).toEqual([
      'update-baseline: only push-baseline may grant write',
      'update-baseline: must run only from a branch',
      'push-baseline: must not run dependency code (npm ci)',
    ]);
  });

  it('push job が無いことを検出する', () => {
    const workflow = `
jobs:
  update-baseline:
    if: github.ref_type == 'branch'
    permissions:
      contents: write
    steps: []
`;
    expect(collectSplitViolations(workflow)).toEqual([
      'push-baseline job is missing',
      'update-baseline: only push-baseline may grant write',
    ]);
  });
});
