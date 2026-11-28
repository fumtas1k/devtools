import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { withProductionCsp } from './helpers';

test('日本語テキストとバイナリファイルをブラウザ内で計算する', async ({ browser }) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (['xhr', 'fetch'].includes(request.resourceType()) || request.method() !== 'GET') {
        requests.push(request.url());
      }
    });
    const output = page.getByRole('textbox', { name: 'SHA-256（16進数）' });
    const run = page.getByRole('button', { name: 'ハッシュを生成' });
    const text = ' 日本語🌱\n';
    await page.getByRole('textbox', { name: 'テキスト' }).fill(text);
    await run.click();
    await expect(output).toHaveValue(createHash('sha256').update(text).digest('hex'));
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    await expect(output).toHaveValue('');
    await expect(run).toBeDisabled();
    const buffer = Buffer.from([255, 0, 13, 10]);
    await page.getByLabel('ファイルを選択').setInputFiles({
      name: 'test.bin',
      mimeType: 'application/octet-stream',
      buffer,
    });
    await run.click();
    await expect(output).toHaveValue(createHash('sha256').update(buffer).digest('hex'));
    await page.getByRole('button', { name: 'クリア' }).click();
    await expect(output).toHaveValue('');
    await expect(run).toBeDisabled();
    expect(requests).toEqual([]);
  });
});

test('方式変更で入力を保持し、計算途中の古い結果を表示しない', async ({ browser }) => {
  await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
    const input = page.getByRole('textbox', { name: 'テキスト' });
    const algorithm = page.getByRole('combobox', { name: 'ハッシュ方式' });
    const run = page.getByRole('button', { name: 'ハッシュを生成' });
    await expect(algorithm).toHaveValue('SHA-256');
    await input.fill('abc');
    await run.click();
    await expect(page.getByRole('textbox', { name: 'SHA-256（16進数）' })).toHaveValue(
      createHash('sha256').update('abc').digest('hex')
    );
    await algorithm.selectOption('SHA-384');
    await expect(input).toHaveValue('abc');
    await expect(page.getByRole('textbox', { name: 'SHA-384（16進数）' })).toHaveValue('');

    await page.evaluate(() => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = (...args) =>
        new Promise((resolve, reject) => {
          document.addEventListener(
            'test-release-digest',
            () => void digest(...args).then(resolve, reject),
            {
              once: true,
            }
          );
          crypto.subtle.digest = digest;
        });
    });
    await run.click();
    await expect(page.getByRole('button', { name: '計算中…' })).toBeDisabled();
    await algorithm.selectOption('SHA-512');
    const output = page.getByRole('textbox', { name: 'SHA-512（16進数）' });
    await page.evaluate(() => document.dispatchEvent(new Event('test-release-digest')));
    await expect(run).toBeEnabled();
    await expect(output).toHaveValue('');
    await run.click();
    await expect(output).toHaveValue(createHash('sha512').update('abc').digest('hex'));
    await algorithm.selectOption('SHA-384');
    await run.click();
    await expect(page.getByRole('textbox', { name: 'SHA-384（16進数）' })).toHaveValue(
      createHash('sha384').update('abc').digest('hex')
    );
  });
});

for (const [variant, reference] of [
  ['MD5', 'md5'],
  ['SHA-1', 'sha1'],
] as const) {
  test(`${variant}は旧チェックサム照合用としてテキスト・ファイルを外部送信せず計算できる`, async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
      const requests: string[] = [];
      const origin = new URL(page.url()).origin;
      page.on('request', (request) => {
        // 入力文字の描画に必要なセルフホストのフォントは送信ではない。
        const url = new URL(request.url());
        const isLocalFont =
          request.method() === 'GET' &&
          request.resourceType() === 'font' &&
          url.origin === origin &&
          url.pathname.startsWith('/_astro/') &&
          url.search === '';
        if (!isLocalFont) requests.push(request.url());
      });
      const algorithm = page.getByRole('combobox', { name: 'ハッシュ方式' });
      const output = page.getByRole('textbox', { name: `${variant}（16進数）` });
      const run = page.getByRole('button', { name: 'ハッシュを生成' });
      const text = ' 日本語🌱\n';
      const input = page.getByRole('textbox', { name: 'テキスト' });
      await input.fill(text);
      await algorithm.selectOption({ label: `${variant}（互換用）` });
      await expect(algorithm).toHaveAccessibleDescription(/署名や改ざん検知/);
      await expect(input).toHaveValue(text);
      await run.click();
      await expect(output).toHaveValue(createHash(reference).update(text).digest('hex'));

      await page.getByRole('button', { name: 'ファイル', exact: true }).click();
      const buffer = Buffer.from([255, 0, 13, 10]);
      await page.getByLabel('ファイルを選択').setInputFiles({
        name: 'test.bin',
        mimeType: 'application/octet-stream',
        buffer,
      });
      await run.click();
      await expect(output).toHaveValue(createHash(reference).update(buffer).digest('hex'));
      await algorithm.selectOption('SHA-256');
      await expect(page.getByText('test.bin', { exact: true })).toBeVisible();
      await expect(algorithm).not.toHaveAccessibleDescription(/署名や改ざん検知/);
      await expect(page.getByRole('textbox', { name: 'SHA-256（16進数）' })).toHaveValue('');
      expect(requests).toEqual([]);
    });
  });
}
