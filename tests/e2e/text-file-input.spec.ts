import { test, expect, type Locator, type Page } from '@playwright/test';
import { waitForReactHydration } from './helpers';

/**
 * JSON 系ツールのファイル読み込み（Issue #1084）。
 * ファイル選択は setInputFiles、ドラッグ&ドロップは DataTransfer 付きの drop を
 * 入力欄に送って再現する（Playwright に OS からのドラッグを行う API がないため）。
 */
async function dropFile(target: Locator, name: string, content: string): Promise<boolean> {
  return target.evaluate(
    (el, file) => {
      const dt = new DataTransfer();
      dt.items.add(new File([file.content], file.name));
      el.dispatchEvent(
        new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })
      );
      const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
      el.dispatchEvent(drop);
      return drop.defaultPrevented;
    },
    { name, content }
  );
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await waitForReactHydration(page);
}

// 完了通知は sr-only の aria-live（role="status" はツール結果用なので付けない）
const loaded = (page: Page, text: string) => page.getByText(text, { exact: true });

test.describe('ファイル読み込み', () => {
  test('JSON整形: ファイルを開くとドロップで入力できる', async ({ page }) => {
    await open(page, '/tools/json-formatter');
    const input = page.getByLabel('入力', { exact: true });
    await page.getByLabel('ファイルを開く').setInputFiles({
      name: 'a.json',
      mimeType: 'application/json',
      buffer: Buffer.from('\uFEFF{"名前":"値"}'),
    });
    await expect(input).toHaveValue('{"名前":"値"}');
    await expect(page.getByLabel('整形結果')).toHaveValue(/"名前": "値"/);
    await expect(loaded(page, 'a.json を読み込みました。')).toBeAttached();

    // 既定の動作（ブラウザがファイルを開く）を止めて読み込む
    expect(await dropFile(input, 'b.json', '[1,2]')).toBe(true);
    await expect(input).toHaveValue('[1,2]');
    await expect(loaded(page, 'b.json を読み込みました。')).toBeAttached();

    // 読めないファイルは入力を変えずにエラーを出す
    await page.getByLabel('ファイルを開く').setInputFiles({
      name: 'sjis.json',
      mimeType: 'application/json',
      buffer: Buffer.from([0x82, 0xa0]),
    });
    await expect(
      page.getByText('UTF-8 のテキストとして読めませんでした。', { exact: false })
    ).toBeVisible();
    await expect(input).toHaveValue('[1,2]');

    // 編集したらファイルのエラーは消える
    await input.fill('{}');
    await expect(
      page.getByText('UTF-8 のテキストとして読めませんでした。', { exact: false })
    ).toHaveCount(0);
  });

  test('JSON差分: 変更前と変更後へ別々に読み込んで比較できる', async ({ page }) => {
    await open(page, '/tools/json-diff');
    const before = page.getByLabel('変更前のJSON');
    const after = page.getByLabel('変更後のJSON');
    await page.getByLabel('変更前のファイルを開く').setInputFiles({
      name: 'before.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"v":1}'),
    });
    expect(await dropFile(after, 'after.json', '{"v":2}')).toBe(true);
    await expect(before).toHaveValue('{"v":1}');
    await expect(after).toHaveValue('{"v":2}');
    await page.getByRole('button', { name: '比較する' }).click();
    await expect(page.getByRole('region', { name: '比較結果' }).getByRole('status')).toHaveText(
      '差分 1 件'
    );
  });

  test('JSON / CSV 変換: .csv を読むと CSV → JSON に切り替わる', async ({ page }) => {
    await open(page, '/tools/json-csv');
    await page.getByLabel('ファイルを開く').setInputFiles({
      name: 'users.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,name\n1,太郎\n'),
    });
    await expect(page.getByRole('button', { name: 'CSV → JSON' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByLabel('変換結果')).toHaveValue(/"name": "太郎"/);
    await expect(
      loaded(page, 'users.csv を読み込みました。変換モードをCSV → JSONに切り替えました。')
    ).toBeAttached();

    // .json を読むと JSON → CSV に戻る
    expect(await dropFile(page.getByLabel('入力', { exact: true }), 'u.json', '[{"id":1}]')).toBe(
      true
    );
    await expect(page.getByRole('button', { name: 'JSON → CSV' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByLabel('変換結果')).toHaveValue(/^id\s*\n1/);
  });

  test('設定ファイル変換: 拡張子から変換元を切り替え、同じ形式なら変換先と入れ替える', async ({
    page,
  }) => {
    await open(page, '/tools/config-converter');
    // 初期は JSON → YAML。YAML を読むと YAML → JSON になる
    expect(
      await dropFile(page.getByLabel('JSON', { exact: true }), 'app.yml', 'server:\n  port: 8080\n')
    ).toBe(true);
    const fromGroup = page.getByRole('group', { name: '変換元フォーマット' });
    const toGroup = page.getByRole('group', { name: '変換先フォーマット' });
    await expect(fromGroup.getByRole('button', { name: 'YAML' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(toGroup.getByRole('button', { name: 'JSON' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByLabel('JSON', { exact: true })).toHaveValue(/"port": 8080/);
    await expect(
      loaded(page, 'app.yml を読み込みました。変換元をYAML、変換先をJSONに切り替えました。')
    ).toBeAttached();
  });

  test('設定ファイル変換: 変換先と重ならなければ変換先は変えない', async ({ page }) => {
    await open(page, '/tools/config-converter');
    const toGroup = page.getByRole('group', { name: '変換先フォーマット' });
    await toGroup.getByRole('button', { name: 'TOML' }).click();
    await page.getByLabel('ファイルを開く').setInputFiles({
      name: 'app.yaml',
      mimeType: 'text/yaml',
      buffer: Buffer.from('port: 8080\n'),
    });
    await expect(
      page.getByRole('group', { name: '変換元フォーマット' }).getByRole('button', { name: 'YAML' })
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(toGroup.getByRole('button', { name: 'TOML' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByLabel('TOML', { exact: true })).toHaveValue(/port = 8080/);
    await expect(
      loaded(page, 'app.yaml を読み込みました。変換元をYAMLに切り替えました。')
    ).toBeAttached();
  });

  test('複数ファイルのドロップは断る', async ({ page }) => {
    await open(page, '/tools/json-formatter');
    const input = page.getByLabel('入力', { exact: true });
    const prevented = await input.evaluate((el) => {
      const dt = new DataTransfer();
      dt.items.add(new File(['1'], 'a.json'));
      dt.items.add(new File(['2'], 'b.json'));
      const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
      el.dispatchEvent(drop);
      return drop.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect(page.getByText('ファイルは1つずつドロップしてください。')).toBeVisible();
    await expect(input).toHaveValue('');
  });
});
