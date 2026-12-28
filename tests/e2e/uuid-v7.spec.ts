import { test, expect } from '@playwright/test';
import { applyProductionCsp, withProductionCsp } from './helpers';

test.describe('UUID v7 生成（production CSP 適用）', () => {
  test('UUIDをデフォルト（10件）生成できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.getByRole('button', { name: '生成' }).click();

      // 「10 件生成」というテキストが表示される
      await expect(page.getByText('10 件生成')).toBeVisible();

      // テーブルに行が存在し、UUID形式（8-4-4-4-12）であることを確認
      const rows = page.locator('table tbody tr');
      await expect(rows).toHaveCount(10);
      const uuidCell = rows.first().locator('td').nth(1);
      const uuidText = await uuidCell.textContent();
      // UUID v7 の正規表現 (バージョン 7 であることを確認)
      expect(uuidText).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
    });
  });

  test('v4 を選択して一括生成し、v7 に戻せる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      const versions = page.getByRole('group', { name: 'UUID バージョン' });
      const v7 = versions.getByRole('button', { name: 'UUID v7' });
      const v4 = versions.getByRole('button', { name: 'UUID v4' });
      await expect(v7).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: '生成' }).click();
      await v4.focus();
      await page.keyboard.press('Enter');
      await expect(v4).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table')).toHaveCount(0);
      await page.getByLabel('生成数').fill('5');
      await page.getByRole('button', { name: '生成' }).click();
      const rows = page.locator('table tbody tr');
      await expect(rows).toHaveCount(5);
      await expect(rows.first()).toHaveAttribute('data-selected', 'false');
      const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const ids = await rows.locator('td:nth-child(2)').allTextContents();
      expect(ids.every((id) => uuidV4.test(id))).toBe(true);
      expect(new Set(ids).size).toBe(5);
      await expect(page.getByRole('columnheader', { name: 'UUID v4' })).toBeVisible();
      await expect(page.getByText('タイムスタンプ（ISO 8601）')).toHaveCount(0);
      await expect(page.getByText('フィールド分解', { exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: '"..."' }).click();
      await rows.first().getByRole('button', { name: 'コピー' }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`"${ids[0]}"`);
      await page.getByRole('button', { name: 'すべてコピー' }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(ids.map((id, i) => `"${id}"${i < ids.length - 1 ? ',' : ''}`).join('\n'));
      await v7.click();
      await expect(page.locator('table')).toHaveCount(0);
      await page.getByRole('button', { name: '生成' }).click();
      await expect(page.locator('table tbody tr').first().locator('td').nth(1)).toHaveText(
        /^"[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/i
      );
      await expect(page.getByText('unix_ts_ms', { exact: true })).toBeVisible();
    });
  });

  test('UUIDを複数件一括生成できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      const countInput = page.getByLabel('生成数');
      await countInput.fill('5');
      await page.getByRole('button', { name: '生成' }).click();

      await expect(page.getByText('5 件生成')).toBeVisible();
      const rows = page.locator('table tbody tr');
      await expect(rows).toHaveCount(5);
    });
  });

  test('クォートスタイルを切り替えられる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.getByRole('button', { name: '生成' }).click();

      const noneBtn = page.getByRole('button', { name: 'なし' });
      const doubleBtn = page.getByRole('button', { name: '"..."' });
      const singleBtn = page.getByRole('button', { name: "'...'" });

      // デフォルトは「なし」が選択されている
      await expect(noneBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(doubleBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(singleBtn).toHaveAttribute('aria-pressed', 'false');

      const uuidCell = page.locator('table tbody tr').first().locator('td').nth(1);
      const coloredUuid = uuidCell.locator('span[aria-label]');

      // UUID v7 の正規表現
      const uuidV7Regex = /[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

      // なしの状態ではクォートが含まれない
      await expect(coloredUuid).toHaveAttribute(
        'aria-label',
        new RegExp(`^${uuidV7Regex.source}$`, 'i')
      );

      // ダブルクォートに切り替え
      await doubleBtn.click();
      await expect(noneBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(doubleBtn).toHaveAttribute('aria-pressed', 'true');

      await expect(coloredUuid).toHaveAttribute(
        'aria-label',
        new RegExp(`^"${uuidV7Regex.source}"$`, 'i')
      );

      // シングルクォートに切り替え
      await singleBtn.click();
      await expect(singleBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(doubleBtn).toHaveAttribute('aria-pressed', 'false');

      await expect(coloredUuid).toHaveAttribute(
        'aria-label',
        new RegExp(`^'${uuidV7Regex.source}'$`, 'i')
      );
    });
  });

  test('行をクリックするとフィールド分解パネルが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.getByRole('button', { name: '生成' }).click();

      // 最初の行をクリック
      await page.locator('table tbody tr').first().click();

      // フィールド分解パネルが表示されることを確認
      await expect(page.getByText('フィールド分解', { exact: true })).toBeVisible();
      await expect(page.getByText('unix_ts_ms', { exact: true })).toBeVisible();
      await expect(page.getByText('ver', { exact: true })).toBeVisible();
    });
  });

  test('行を Tab フォーカス + Enter / Space で選択できる（WCAG 2.1.1 / CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.getByRole('button', { name: '生成' }).click();

      const rows = page.locator('table tbody tr');
      await expect(rows).toHaveCount(10);

      // a11y: <tr> は aria-selected を持たない (素 <table> 配下では ARIA spec 違反のため
      // aria-current で表現する。issue #263)
      await expect(rows.first()).not.toHaveAttribute('aria-selected', /.*/);

      // 各 clickable row が Tab フォーカス可能であること (WCAG 2.1.1 / issue #264)
      await expect(rows.first()).toHaveAttribute('tabindex', '0');

      // 初期状態: 生成直後は selectedIndex=0 で row 0 が選択済み
      await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');

      // Enter で row 1 を選択
      await rows.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(rows.nth(1)).toHaveAttribute('aria-current', 'true');
      await expect(rows.nth(0)).not.toHaveAttribute('aria-current', /.*/);
      await expect(page.getByText('フィールド分解', { exact: true })).toBeVisible();

      // Space で row 2 を選択 (Space スクロール抑止も含めて検証)
      await rows.nth(2).focus();
      await page.keyboard.press(' ');
      await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
      await expect(rows.nth(1)).not.toHaveAttribute('aria-current', /.*/);
    });
  });

  test('「すべてコピー」: none では改行のみ・quoted では trailing comma 付き array-like で出力する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.getByRole('button', { name: '生成' }).click();
      await expect(page.getByText('10 件生成')).toBeVisible();

      // none では comma が付かず改行のみで結合される
      await page.getByRole('button', { name: 'すべてコピー' }).click();
      const noneCopied = await page.evaluate(() => navigator.clipboard.readText());
      expect(noneCopied).not.toContain(',');
      expect(noneCopied.split('\n')).toHaveLength(10);

      // double では各行にダブルクォート + trailing comma（最終行を除く）
      await page.getByRole('button', { name: '"..."' }).click();
      await page.getByRole('button', { name: 'すべてコピー' }).click();
      const doubleCopied = await page.evaluate(() => navigator.clipboard.readText());
      const doubleLines = doubleCopied.split('\n');
      expect(doubleLines).toHaveLength(10);
      // 最終行以外は `"...",` で終わる
      for (const line of doubleLines.slice(0, -1)) {
        expect(line).toMatch(/^".+",$/);
      }
      // 最終行は trailing comma 無し
      expect(doubleLines[doubleLines.length - 1]).toMatch(/^".+"$/);
    });
  });

  test('クリアボタンでリストをリセットできる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      await page.getByRole('button', { name: '生成' }).click();
      await expect(page.getByText('10 件生成')).toBeVisible();

      // 最初の行をクリックしてフィールド分解パネルを表示
      await page.locator('table tbody tr').first().click();
      await expect(page.getByText('フィールド分解', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'クリア' }).click();
      await expect(page.getByText('0 件生成')).not.toBeVisible();
      await expect(page.locator('table')).not.toBeVisible();
      // 一覧ごとボタンが消えるので、フォーカスを生成数の欄へ戻す（#1123）
      await expect(page.getByLabel('生成数')).toBeFocused();
      await expect(page.getByText('フィールド分解', { exact: true })).not.toBeVisible();
    });
  });

  test('既存の UUID v7 を解析してタイムスタンプとフィールド分解を表示する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      const input = page.getByRole('textbox', { name: 'UUID', exact: true });
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(input).toHaveValue('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');

      const result = page.getByLabel('UUID の解析結果');
      await expect(result).toContainText('v7: Unix 時刻ベース（ソート可能）');
      await expect(result).toContainText('RFC 9562（RFC 4122）');
      await expect(result).toContainText('2022-02-22T19:22:22.000Z');
      // 生成結果が無くても、解析した v7 のフィールド分解パネルを出す
      await expect(page.locator('table')).toHaveCount(0);
      await expect(page.getByText('フィールド分解', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'クリア' }).click();
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(result).toHaveCount(0);
      await expect(page.getByText('フィールド分解', { exact: true })).toHaveCount(0);
    });
  });

  test('UUID v1 は clock_seq と node も表示し、ハイフンなしの大文字も読める（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      const input = page.getByRole('textbox', { name: 'UUID', exact: true });
      // RFC 9562 Appendix A.1 のテストベクタ
      await input.fill('C232AB00941411ECB3C89F6BDECED846');
      const result = page.getByLabel('UUID の解析結果');
      await expect(result).toContainText('c232ab00-9414-11ec-b3c8-9f6bdeced846');
      await expect(result).toContainText('v1: 時刻ベース');
      await expect(result).toContainText('2022-02-22T19:22:22.000Z');
      await expect(result).toContainText('9f:6b:de:ce:d8:46');
      await expect(page.getByText('フィールド分解', { exact: true })).toHaveCount(0);

      await input.fill('6ba7b810-9dad-41d1-80b4-00c04fd430c8');
      await expect(result).toContainText('v4: ランダム');
      await expect(result).toContainText('含まない');
    });
  });

  test('不正な UUID は理由を示すエラーを出す（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/uuid-v7', async (page) => {
      const input = page.getByRole('textbox', { name: 'UUID', exact: true });

      await input.fill('017f22e2-79b0-7cc3-98c4');
      await expect(page.getByRole('alert')).toHaveText('UUID は 16 進数 32 桁です');
      await expect(page.getByText('入力は 20 桁です')).toBeVisible();
      await expect(input).toHaveAttribute('aria-invalid', 'true');

      await input.fill('017f22e2-79b0-7cc3-98c4-dc0c0c07398g');
      await expect(page.getByRole('alert')).toContainText('使えない文字が含まれています');
      await expect(page.getByText('使えない文字: g', { exact: true })).toBeVisible();

      await input.fill('01ARZ3NDEKTSV4RRFFQ69G5FAV');
      await expect(page.getByRole('alert')).toHaveText(
        'ULID の形式です。ULID 生成ツールで解析できます'
      );
      await expect(page.getByLabel('UUID の解析結果')).toHaveCount(0);
    });
  });

  // 陽性対照 — ゲート自体の動作確認
  test('applyProductionCsp は実際に CSP 違反を捕捉する（ゲート自体の動作確認）', async ({
    browser,
  }) => {
    // helper の組み合わせが将来壊れたとき「ゲートが空回りしているのに green」
    // になる事故を防ぐメタテスト。意図的に CSP 違反を発生させ guard.violations
    // が確実に増えることを確認する。
    //
    // 設計メモ:
    // - browser から新規 context + 新規 page を作る。
    // - page.evaluate(() => eval(...)) は Playwright が CDP Runtime.evaluate
    //   経由でコードを評価するため CSP `unsafe-eval` を回避してしまう。代わりに
    //   「外部 origin の <script src>」を DOM に挿入する経路で違反を起こす。
    //   PRODUCTION_CSP は `script-src 'self' 'unsafe-inline'` のため
    //   blocked.invalid の外部スクリプトは確実に block され Chromium が
    //   "Refused to load the script ... because it violates the following
    //    Content Security Policy directive ..." を console error に出す。
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const guard = await applyProductionCsp(page);
      const response = await page.goto('/tools/uuid-v7');
      // 前提検証: route 注入によって本番 CSP がレスポンスヘッダに乗っていること
      expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
      await page.evaluate(() => {
        const script = document.createElement('script');
        script.src = 'https://blocked.invalid/violates-csp.js';
        document.head.appendChild(script);
      });
      await expect.poll(() => guard.violations.length).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });
});
