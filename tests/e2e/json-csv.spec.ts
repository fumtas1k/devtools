import * as fs from 'fs';
import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';

test.describe('JSON / CSV 変換（production CSP 適用）', () => {
  test('JSON → CSV: サンプルデータを変換できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByLabel('変換結果')).not.toHaveValue('');
      await expect(page.getByLabel('変換結果')).toHaveValue(/id/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/name/);
    });
  });

  test('JSON → CSV: フラットなJSONをCSVに変換する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill('[{"id":1,"name":"太郎"},{"id":2,"name":"花子"}]');
      await expect(page.getByLabel('変換結果')).toHaveValue(/id,name/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/太郎/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/花子/);
    });
  });

  test('JSON → CSV: ネストオブジェクトをドット記法でフラット化する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill('[{"name":"太郎","address":{"city":"東京"}}]');
      await expect(page.getByLabel('変換結果')).toHaveValue(/address\.city/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/東京/);
    });
  });

  test('JSON → CSV: 不正なJSONでエラーを表示する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill('not valid json');
      await expect(page.getByRole('alert')).toBeVisible();
    });
  });

  test('CSV → JSON: サンプルデータを変換できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByLabel('変換結果')).not.toHaveValue('');
      await expect(page.getByLabel('変換結果')).toHaveValue(/\[/);
    });
  });

  test('CSV → JSON: CSVをJSONに変換する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await page.getByLabel('入力').fill('id,name\n1,太郎\n2,花子');
      await expect(page.getByLabel('変換結果')).toHaveValue(/"id"/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/太郎/);
    });
  });

  test('モード切替で入出力がクリアされる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill('[{"id":1}]');
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await expect(page.getByLabel('入力')).toHaveValue('');
    });
  });

  test('JSON → CSV: フォーミュラインジェクションをエスケープする（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      // 注: 本ツールは useCodec フックでリアルタイム変換しているため
      // 「JSON → CSV」「CSV → JSON」はモード切替トグルであり明示的な変換ボタンは存在しない。
      // 入力欄を埋めるだけで変換結果が反映される（他の JSON→CSV 系 e2e テストと同方針）。
      await page.getByLabel('入力').fill('[{"formula":"=SUM(A1:A10)","plus":"+1+1","at":"@SUM"}]');
      // 先頭にシングルクォートが付加され、Excel が数式として解釈しない
      await expect(page.getByLabel('変換結果')).toHaveValue(/'=SUM\(A1:A10\)/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/'\+1\+1/);
      await expect(page.getByLabel('変換結果')).toHaveValue(/'@SUM/);
    });
  });

  test('JSON → CSV: 見出しをエスケープしても各列の値を保持する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill(JSON.stringify([{ '=1+1': '=1+1', "'=1+1": '別の値' }]));
      await expect(page.getByLabel('変換結果')).toHaveValue("'=1+1,'=1+1\n'=1+1,別の値");
    });
  });

  test('JSON → CSV: タイピング直後はダウンロードボタンが disabled になり、デバウンス完了後に有効化される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      const downloadBtn = page.getByRole('button', { name: 'CSVダウンロード' });
      const inputField = page.getByLabel('入力');

      // 有効な JSON を入力してボタンを表示させ、デバウンス完了を待つ
      await inputField.fill('[{"id":1}]');
      await expect(downloadBtn).toBeVisible({ timeout: 2000 });
      await expect(downloadBtn).toBeEnabled({ timeout: 2000 });

      // 新しい入力でデバウンス中（isPending = true）→ ボタンが disabled になる
      await inputField.fill('[{"id":2}]');
      await expect(downloadBtn).toBeDisabled();

      // デバウンス完了（useCodec の既定値）後に再び有効化される
      // timeout: 3000 は useCodec の既定 debounceMs（300ms）に対する余裕
      await expect(downloadBtn).toBeEnabled({ timeout: 3000 });
    });
  });

  test('JSON → CSV: ダウンロードした CSV は UTF-8 BOM 付きで、画面の出力には BOM が付かない（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByLabel('入力').fill('[{"id":1,"name":"太郎"}]');
      const output = page.getByLabel('変換結果');
      await expect(output).toHaveValue(/^id,name\s+1,太郎$/);

      const downloadBtn = page.getByRole('button', { name: 'CSVダウンロード' });
      await expect(downloadBtn).toBeEnabled({ timeout: 3000 });

      const downloadPromise = page.waitForEvent('download');
      await downloadBtn.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('output.csv');
      const bytes = fs.readFileSync((await download.path())!);

      // 先頭 3 バイトが UTF-8 BOM（EF BB BF）で、その直後から CSV 本文（CRLF のまま）が始まる
      expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      expect(bytes.subarray(3).toString('utf8')).toBe('id,name\r\n1,太郎');
    });
  });

  test('CSV → JSON: 変換結果を output.json としてダウンロードできる（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/json-csv', async (page) => {
      await page.getByRole('button', { name: 'CSV → JSON' }).click();
      await page.getByLabel('入力').fill('id,name\n1,太郎');
      const output = page.getByLabel('変換結果');
      await expect(output).toHaveValue(/"name": "太郎"/);

      const downloadBtn = page.getByRole('button', { name: 'JSONダウンロード' });
      await expect(downloadBtn).toBeEnabled({ timeout: 3000 });
      const downloadPromise = page.waitForEvent('download');
      await downloadBtn.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('output.json');
      // 画面の出力と同じ内容（BOM なし）
      expect(fs.readFileSync((await download.path())!, 'utf8')).toBe(await output.inputValue());
    });
  });
});
