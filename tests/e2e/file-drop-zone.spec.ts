import { createHash } from 'node:crypto';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { waitForReactHydration } from './helpers';

/**
 * ファイル読み込みボタンの文言と置き場所（docs/decisions.md [212]）。
 * - 中身を入力欄に読み込むツール: ラベル行の「ファイルを開く」
 * - ファイル自体が入力のツール: ドロップ枠の中の「ファイルを選択」（枠全体がドロップ先）
 * ドロップは DataTransfer 付きの drop を枠の説明文に送って再現する（text-file-input.spec.ts と同じ）。
 */
async function dropFiles(target: Locator, files: { name: string; content: string }[]) {
  return target.evaluate((el, list) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(new File([f.content], f.name));
    el.dispatchEvent(
      new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })
    );
    const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(drop);
    return drop.defaultPrevented;
  }, files);
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await waitForReactHydration(page);
}

const OLD_LABELS = ['JSONファイルを選択', '画像を選択', '別のファイルを選択', 'ファイル選択'];

test.describe('ファイル読み込みの文言と置き場所', () => {
  const openFileTools: { path: string; label: string }[] = [
    { path: '/tools/mcp-config-inspector', label: 'MCP設定 JSON' },
    { path: '/tools/cert-decoder', label: '証明書を貼り付け' },
    { path: '/tools/key-converter', label: '鍵を貼り付け' },
  ];
  for (const { path, label } of openFileTools) {
    test(`${path}: 入力欄のラベル行に「ファイルを開く」がある`, async ({ page }) => {
      await open(page, path);
      // 入力欄より上（ラベル行）にある
      const field = await page.getByLabel(label, { exact: true }).boundingBox();
      const button = await page
        .locator('label.btn-file-input', { hasText: 'ファイルを開く' })
        .boundingBox();
      expect(button!.y + button!.height).toBeLessThanOrEqual(field!.y);
      for (const old of OLD_LABELS) {
        await expect(page.getByLabel(old, { exact: true })).toHaveCount(0);
      }
    });
  }

  test('JSON差分: 変更前・変更後のラベル行に「ファイルを開く」がある', async ({ page }) => {
    await open(page, '/tools/json-diff');
    await expect(page.getByLabel('変更前のファイルを開く')).toBeAttached();
    await expect(page.getByLabel('変更後のファイルを開く')).toBeAttached();
    // 入力欄より上（ラベル行）にある
    const before = await page.getByLabel('変更前のJSON').boundingBox();
    const button = await page
      .locator('label.btn-file-input', { hasText: '変更前のファイルを開く' })
      .boundingBox();
    expect(button!.y + button!.height).toBeLessThanOrEqual(before!.y);
  });
});

test.describe('ドロップ枠', () => {
  test('ハッシュ計算: 枠にドロップしたファイルのハッシュを計算する', async ({ page }) => {
    await open(page, '/tools/hash-calculator');
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    const description = page.getByText(
      'ハッシュ値を計算するファイルをドラッグ&ドロップ、または選択'
    );
    expect(await dropFiles(description, [{ name: 'abc.txt', content: 'abc' }])).toBe(true);
    await expect(page.getByText('abc.txt', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'ハッシュを生成' }).click();
    await expect(page.getByTestId('hash-SHA-256')).toHaveText(
      createHash('sha256').update('abc').digest('hex'),
      { timeout: 15_000 }
    );
  });

  test('[陽性対照] 複数ファイルのドロップは断り、ファイルを選ばない', async ({ page }) => {
    await open(page, '/tools/hash-calculator');
    await page.getByRole('button', { name: 'ファイル', exact: true }).click();
    const description = page.getByText(
      'ハッシュ値を計算するファイルをドラッグ&ドロップ、または選択'
    );
    expect(
      await dropFiles(description, [
        { name: 'a.txt', content: 'a' },
        { name: 'b.txt', content: 'b' },
      ])
    ).toBe(true);
    await expect(page.getByText('ファイルは1つずつドロップしてください。')).toBeVisible();
    await expect(page.getByText('a.txt', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'ハッシュを生成' })).toBeDisabled();
  });

  test('Base64: 入力欄の下の枠にドロップしたファイルをエンコードする', async ({ page }) => {
    await open(page, '/tools/base64');
    const description = page.getByText('エンコードするファイルをドラッグ&ドロップ、または選択');
    expect(await dropFiles(description, [{ name: 'hi.txt', content: 'hi' }])).toBe(true);
    await expect(page.getByRole('button', { name: 'ファイルを外す' })).toBeVisible();
    await expect(page.getByLabel('変換結果')).toHaveValue('aGk=');
    // ファイルを選んだ後も、置き換えは同じ「ファイルを選択」でできる
    await expect(page.getByLabel('ファイルを選択', { exact: true })).toBeAttached();
  });
});
