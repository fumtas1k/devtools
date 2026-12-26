import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';
import { waitForBase64Interaction } from './base64-readiness';

test.describe('Base64 エンコード/デコード（production CSP 適用）', () => {
  test('標準形式でエンコードできる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(
      browser,
      '/tools/base64',
      async (page) => {
        await waitForBase64Interaction(page);
        await page.getByLabel('入力').fill('Hello');
        await expect(page.getByLabel('変換結果')).toHaveValue('SGVsbG8=');
      },
      { skipHydration: true }
    );
  });

  test('標準形式でデコードできる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(
      browser,
      '/tools/base64',
      async (page) => {
        await waitForBase64Interaction(page);
        await page.getByRole('button', { name: 'デコード' }).click();
        await page.getByLabel('入力').fill('SGVsbG8=');
        await expect(page.getByLabel('変換結果')).toHaveValue('Hello');
      },
      { skipHydration: true }
    );
  });

  test('URL-safe 形式でエンコードできる（パディングなし、CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(
      browser,
      '/tools/base64',
      async (page) => {
        await waitForBase64Interaction(page);
        const urlSafe = page.getByRole('button', { name: 'URL-safe', exact: true });
        await urlSafe.click();
        await expect(urlSafe).toHaveAttribute('aria-pressed', 'true');
        await page.getByLabel('入力').fill('ÿÿ');
        await expect(page.getByLabel('変換結果')).toHaveValue('w7_Dvw');
      },
      { skipHydration: true }
    );
  });

  test('モード切替時に入力・出力がリセットされる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      await page.getByLabel('入力').fill('Hello');
      await expect(page.getByLabel('変換結果')).toHaveValue('SGVsbG8=');

      await page.getByRole('button', { name: 'デコード' }).click();

      await expect(page.getByLabel('入力')).toHaveValue('');
      await expect(page.getByLabel('変換結果')).toHaveValue('');
    });
  });

  test('形式切替時に入力が保持され出力が再計算される（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      await page.getByLabel('入力').fill('Hello');
      await expect(page.getByLabel('変換結果')).toHaveValue('SGVsbG8=');

      await page.getByRole('button', { name: 'URL-safe' }).click();

      await expect(page.getByLabel('入力')).toHaveValue('Hello');
      await expect(page.getByLabel('変換結果')).toHaveValue('SGVsbG8');
    });
  });

  test('不正な入力でエラーメッセージを表示する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      await page.getByRole('button', { name: 'デコード' }).click();
      await page.getByLabel('入力').fill('!!!invalid!!!');
      await expect(page.getByRole('alert')).toBeVisible();
    });
  });

  test('クリアボタンで入力・出力がリセットされる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      await page.getByLabel('入力').fill('Hello');
      await expect(page.getByLabel('変換結果')).toHaveValue('SGVsbG8=');

      await page.getByRole('button', { name: 'クリア' }).click();

      await expect(page.getByLabel('入力')).toHaveValue('');
      await expect(page.getByLabel('変換結果')).toHaveValue('');
    });
  });

  test.describe('ファイル・バイナリ', () => {
    // 1x1 の PNG
    const PNG_BASE64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const pngBuffer = Buffer.from(PNG_BASE64, 'base64');

    test('ファイルを Base64 と Data URI に変換できる（CSP 違反なし）', async ({ browser }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByLabel('ファイルを選択').setInputFiles({
          name: 'dot.png',
          mimeType: 'image/png',
          buffer: pngBuffer,
        });
        await expect(page.getByText('dot.png')).toBeVisible();
        await expect(page.getByLabel('変換結果')).toHaveValue(PNG_BASE64);

        await page.getByRole('button', { name: 'Data URI' }).click();
        await expect(page.getByLabel('変換結果')).toHaveValue(
          `data:image/png;base64,${PNG_BASE64}`
        );

        await page.getByRole('button', { name: 'ファイルを外す' }).click();
        await expect(page.getByLabel('入力')).toHaveValue('');
        await expect(page.getByLabel('変換結果')).toHaveValue('');
      });
    });

    test('上限を超えるファイルはエラーにする（CSP 違反なし）', async ({ browser }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByLabel('ファイルを選択').setInputFiles({
          name: 'big.bin',
          mimeType: 'application/octet-stream',
          buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
        });
        await expect(page.getByRole('alert')).toContainText('読み込めません');
        await expect(page.getByLabel('変換結果')).toHaveValue('');
      });
    });

    test('画像の Data URI をデコードすると 16 進表示・プレビュー・保存ができる（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByRole('button', { name: 'デコード' }).click();
        await page.getByLabel('入力').fill(`data:image/png;base64,${PNG_BASE64}`);

        await expect(page.getByLabel('変換結果')).toHaveValue(
          /^00000000 {2}89 50 4e 47 0d 0a 1a 0a {2}00 00 00 0d 49 48 44 52 {2}\|\.PNG\.\.\.\.\.\.\.\.IHDR\|/
        );
        await expect(page.getByText('テキストではないデータです（PNG 画像・')).toBeVisible();
        await expect(page.getByAltText('デコードした画像のプレビュー')).toBeVisible();
        await expect(page.getByRole('alert')).toHaveCount(0);

        const downloadPromise = page.waitForEvent('download');
        await page.getByRole('button', { name: 'ファイルに保存' }).click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe('decoded.png');
        const saved = await download.createReadStream();
        const chunks: Buffer[] = [];
        for await (const chunk of saved) chunks.push(chunk as Buffer);
        expect(Buffer.concat(chunks).equals(pngBuffer)).toBe(true);
      });
    });

    test('形式不明のバイナリは 16 進表示して .bin で保存する（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByRole('button', { name: 'デコード' }).click();
        await page.getByLabel('入力').fill('//4A');

        await expect(page.getByLabel('変換結果')).toHaveValue(/^00000000 {2}ff fe 00 /);
        await expect(page.getByText('テキストではないデータです（形式不明・3 B）。')).toBeVisible();
        await expect(page.getByAltText('デコードした画像のプレビュー')).toHaveCount(0);

        const downloadPromise = page.waitForEvent('download');
        await page.getByRole('button', { name: 'ファイルに保存' }).click();
        expect((await downloadPromise).suggestedFilename()).toBe('decoded.bin');
      });
    });

    test('テキストになる Data URI はテキストとして表示する（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByRole('button', { name: 'デコード' }).click();
        await page.getByLabel('入力').fill('data:text/plain;charset=utf-8;base64,SGVsbG8=');
        await expect(page.getByLabel('変換結果')).toHaveValue('Hello');
        await expect(page.getByRole('button', { name: 'ファイルに保存' })).toHaveCount(0);
      });
    });

    test('テキストを Data URI にでき、URL-safe でも標準形式で出す（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByRole('button', { name: 'Data URI' }).click();
        await page.getByLabel('入力').fill('ÿÿ');
        await expect(page.getByLabel('変換結果')).toHaveValue(
          'data:text/plain;charset=utf-8;base64,w7/Dvw=='
        );
        await page.getByRole('button', { name: 'URL-safe', exact: true }).click();
        await expect(page.getByText('Data URI は標準 Base64 で出力します。')).toBeVisible();
        await expect(page.getByLabel('変換結果')).toHaveValue(
          'data:text/plain;charset=utf-8;base64,w7/Dvw=='
        );
      });
    });

    test(';base64 の無い Data URI はエラーにする（CSP 違反なし）', async ({ browser }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByRole('button', { name: 'デコード' }).click();
        await page.getByLabel('入力').fill('data:text/plain,hello');
        await expect(page.getByRole('alert')).toContainText('Base64 形式ではない Data URI');
      });
    });

    test('ファイルの選択・解除でフォーカスが失われず、モード切替でファイルが外れる（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByLabel('ファイルを選択').setInputFiles({
          name: 'dot.png',
          mimeType: 'image/png',
          buffer: pngBuffer,
        });
        const remove = page.getByRole('button', { name: 'ファイルを外す' });
        await expect(remove).toBeFocused();

        await page.keyboard.press('Enter');
        await expect(page.getByLabel('入力')).toBeFocused();

        await page.getByLabel('ファイルを選択').setInputFiles({
          name: 'dot.png',
          mimeType: 'image/png',
          buffer: pngBuffer,
        });
        await expect(page.getByLabel('変換結果')).toHaveValue(PNG_BASE64);
        await page.getByRole('button', { name: 'デコード' }).click();
        await expect(page.getByText('dot.png')).toHaveCount(0);
        await expect(page.getByLabel('変換結果')).toHaveValue('');
      });
    });

    test('上限を超えるファイルを選び直しても読み込み済みのファイルは残る（CSP 違反なし）', async ({
      browser,
    }) => {
      await withProductionCsp(browser, '/tools/base64', async (page) => {
        await page.getByLabel('ファイルを選択').setInputFiles({
          name: 'dot.png',
          mimeType: 'image/png',
          buffer: pngBuffer,
        });
        await page.getByLabel('別のファイルを選択').setInputFiles({
          name: 'big.bin',
          mimeType: 'application/octet-stream',
          buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
        });
        await expect(page.getByRole('alert')).toContainText('（選択: 5,242,881 バイト）');
        await expect(page.getByText('dot.png')).toBeVisible();
        await expect(page.getByLabel('変換結果')).toHaveValue(PNG_BASE64);
      });
    });
  });
});
