import { createHash } from 'node:crypto';
import { truncate, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { withProductionCsp } from './helpers';

const algorithms = ['SHA-256', 'SHA-384', 'SHA-512', 'SHA-1', 'MD5'] as const;
const maxBytes = 32 * 1024 * 1024;

async function expectResults(page: Page, input: string | Buffer) {
  for (const name of algorithms) {
    const hex = createHash(name.replace('-', '').toLowerCase()).update(input).digest('hex');
    await expect(page.getByTestId(`hash-${name}`)).toHaveText(hex, { timeout: 15_000 });
  }
}

test('1回で5方式を表示し、互換用を分け、入力や結果を外部送信しない', async ({ browser }) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    const requests: string[] = [];
    const origin = new URL(page.url()).origin;
    page.on('request', (request) => {
      const url = new URL(request.url());
      const isLocalFont =
        request.method() === 'GET' &&
        request.resourceType() === 'font' &&
        url.origin === origin &&
        url.pathname.startsWith('/_astro/') &&
        url.search === '';
      if (!isLocalFont) requests.push(request.url());
    });
    const input = page.getByRole('textbox', { name: 'テキスト' });
    const run = page.getByRole('button', { name: 'ハッシュを生成' });
    const text = ' 日本語🌱\n';
    await input.fill(text);
    await expect(page.getByTestId('hash-SHA-256')).toHaveCount(0);
    await run.click();
    await expectResults(page, text);
    const legacy = page.getByRole('region', { name: '互換用' });
    await expect(legacy).toHaveAccessibleDescription(/署名や改ざん検知/);
    for (const name of ['SHA-1', 'MD5']) {
      await expect(legacy.getByRole('button', { name: `${name}をコピー` })).toBeVisible();
    }
    const copy = page.getByRole('button', { name: 'SHA-512をコピー' });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await copy.click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(createHash('sha512').update(text).digest('hex'));
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    await expect(page.getByTestId('hash-SHA-256')).toHaveCount(0);
    await expect(run).toBeDisabled();
    expect(requests).toEqual([]);
  });
});

test('スマホ幅で上限同等のファイルを計算し、上限を超えると拒否する', async ({
  browser,
}, testInfo) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const payload = Buffer.alloc(maxBytes);
    payload[0] = 255;
    payload[payload.length - 1] = 65;
    const errors: string[] = [];
    page.on('crash', () => errors.push('crash'));
    page.on('pageerror', (error) => errors.push(error.message));
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    const picker = page.getByLabel('ファイルを選択');
    const run = page.getByRole('button', { name: 'ハッシュを生成' });
    const path = testInfo.outputPath('limit.bin');
    await writeFile(path, payload);
    await picker.setInputFiles(path);
    await run.click();
    await expectResults(page, payload);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390
    );
    const oversized = testInfo.outputPath('over-limit.bin');
    await writeFile(oversized, '');
    await truncate(oversized, maxBytes + 1);
    await picker.setInputFiles(oversized);
    await run.click();
    await expect(page.getByText('32 MiB以下のファイルを選んでください。')).toBeVisible();
    await expect(page.getByTestId('hash-SHA-256')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test('計算途中でクリアしても古い結果を復活させず、再計算できる', async ({ browser }) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    await page.evaluate(() => {
      const slice = Blob.prototype.slice;
      Blob.prototype.slice = function (...args) {
        Blob.prototype.slice = slice;
        const chunk = slice.apply(this, args);
        const read = chunk.arrayBuffer.bind(chunk);
        chunk.arrayBuffer = () =>
          new Promise((resolve, reject) => {
            document.addEventListener('test-read-file', () => void read().then(resolve, reject), {
              once: true,
            });
          });
        return chunk;
      };
    });
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    await page.getByLabel('ファイルを選択').setInputFiles({
      name: 'old.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from([1, 2, 3]),
    });
    await page.getByRole('button', { name: 'ハッシュを生成' }).click();
    await expect(page.getByRole('button', { name: '計算中…' })).toBeDisabled();
    await page.getByRole('button', { name: 'クリア' }).click();
    await page.evaluate(() => document.dispatchEvent(new Event('test-read-file')));
    const run = page.getByRole('button', { name: 'ハッシュを生成' });
    await expect(run).toBeDisabled();
    await expect(page.getByTestId('hash-SHA-256')).toHaveCount(0);
    await page.getByRole('button', { name: 'テキスト', exact: true }).click();
    await page.getByRole('textbox', { name: 'テキスト' }).fill('new input');
    await run.click();
    await expectResults(page, 'new input');
  });
});

test('期待するハッシュ値を桁数で方式を判断して照合し、一致・不一致を読み上げる', async ({
  browser,
}) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    const sha256 = createHash('sha256').update('abc').digest('hex');
    const md5 = createHash('md5').update('abc').digest('hex');
    const expected = page.getByRole('textbox', { name: '期待するハッシュ値（任意）' });
    const verdict = page.locator('[role="status"][aria-atomic="true"]');
    await page.getByRole('textbox', { name: 'テキスト' }).fill('abc');
    await expected.fill(`  ${sha256.slice(0, 32).toUpperCase()} ${sha256.slice(32)}  `);
    await expect(page.getByText('SHA-256の値として照合します。')).toBeVisible();
    await expect(verdict).toHaveText('');
    await page.getByRole('button', { name: 'ハッシュを生成' }).click();
    await expect(verdict).toHaveText(/SHA-256の計算結果と一致しました。/);
    const sha256Term = page.getByRole('term').filter({ hasText: 'SHA-256' });
    await expect(sha256Term).toHaveText(/^SHA-256\s*一致$/);

    await expected.fill(`${sha256.slice(0, -1)}0`);
    await expect(verdict).toHaveText(/SHA-256の計算結果と一致しません。/);
    await expect(sha256Term).toHaveText(/^SHA-256\s*不一致$/);

    await expected.fill(md5);
    await expect(verdict).toHaveText(/MD5の計算結果と一致しました。.*SHA-256以上/);
    await expect(sha256Term).toHaveText('SHA-256');
    await expect(page.getByRole('term').filter({ hasText: 'MD5' })).toHaveText(/^MD5\s*一致$/);

    await expected.fill(`${sha256}  abc.txt`);
    await expect(verdict).toHaveText(/SHA-256の計算結果と一致しました。/);

    await expected.fill(`sha256:${sha256}`);
    await expect(page.getByRole('alert')).toHaveText(/16進数（0〜9、a〜f）以外/);
    await expect(expected).toHaveAttribute('aria-invalid', 'true');
    await expect(verdict).toHaveText('');

    await expected.fill('0'.repeat(50));
    await expect(page.getByText('50桁の値は照合できません。')).toBeVisible();

    await expected.fill(md5);
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    await expect(expected).toHaveValue(md5);
    await expect(verdict).toHaveText('');
    await page.getByRole('button', { name: 'クリア' }).click();
    await expect(expected).toHaveValue('');
  });
});
