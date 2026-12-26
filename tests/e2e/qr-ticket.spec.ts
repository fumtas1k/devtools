import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';
import { decodeDownloadedQrPng } from './qr-png';

test.describe('QRチケット（production CSP 適用）', () => {
  test.setTimeout(30000);

  // ──────────────────────────────────────────────────────────
  // 基本構造
  // ──────────────────────────────────────────────────────────

  test('生成タブの各セクションが表示される（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await expect(page.getByRole('heading', { name: '鍵ペア' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'イベント情報' })).toBeVisible();
      await expect(page.getByRole('heading', { name: /チケットリスト/ })).toBeVisible();
    });
  });

  test('検証タブに切り替えると公開鍵・QR読取セクションが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '検証' }).click();
      await expect(page.getByRole('heading', { name: '公開鍵' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'QR読取' })).toBeVisible();
    });
  });

  // ──────────────────────────────────────────────────────────
  // 鍵ペア生成
  // ──────────────────────────────────────────────────────────

  test('「鍵ペアを新規生成」で秘密鍵・公開鍵が表示される（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      for (const label of ['秘密鍵（主催者が保管）', '公開鍵（検証スタッフへ共有）']) {
        const field = page.getByLabel(label);
        await expect(field).toBeVisible({ timeout: 10000 });
        await expect(field).not.toHaveValue('');
        await expect(field).toHaveAttribute('readonly', '');
        await expect(field).toHaveAttribute('autocomplete', 'off');
        expect(
          await field.evaluate((element) => element.closest('[aria-live], [role="status"]'))
        ).toBeNull();
        const value = await field.inputValue();
        await field.locator('..').getByRole('button', { name: 'コピー' }).click();
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(value);
      }
    });
  });

  // ──────────────────────────────────────────────────────────
  // バリデーション
  // ──────────────────────────────────────────────────────────

  test('鍵なし状態では一括生成ボタンが無効化されている（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      // 鍵ペアがない場合は disabled={!cryptoKeyPair} により無効化される
      await expect(page.getByRole('button', { name: '一括生成' })).toBeDisabled();
    });
  });

  test('イベントIDが空の状態で一括生成するとエラーメッセージが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByRole('button', { name: '一括生成' }).click();
      await expect(page.getByRole('alert')).toContainText('イベントIDを入力してください');
    });
  });

  test('入力項目の合計が250バイトを超えるとエラーが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });

      // 日本語50文字 = 150バイト → 合計約263B (> 250)
      const longName = 'あ'.repeat(50);

      await page.getByLabel('イベントID').fill('event');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByLabel('参加者名 1').fill(longName);

      await page.getByRole('button', { name: '一括生成' }).click();
      await expect(page.getByRole('alert')).toContainText(
        '上限（250バイト）を超えているチケットがあります'
      );
    });
  });

  // ──────────────────────────────────────────────────────────
  // QR生成フロー
  // ──────────────────────────────────────────────────────────

  test('チケット入力のマークアップは QR SVG に注入されない', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      const payload = `<svg onload="alert(1)"><script>alert(1)</script>&'"`;
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByLabel('秘密鍵（主催者が保管）')).not.toHaveValue('');
      await page.getByLabel('イベントID').fill('event');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByLabel('参加者名 1').fill(payload);
      await page.getByRole('button', { name: '一括生成' }).click();

      const container = page.getByTestId('qr-code-container').first();
      await expect(container.locator('svg')).toHaveCount(1);
      await expect(container.locator('svg > rect')).toHaveCount(1);
      await expect(container.locator('svg > path')).toHaveCount(1);
      await expect(container.locator('script, [onload], title')).toHaveCount(0);
      await expect(page.getByText(payload, { exact: true })).toBeVisible();
    });
  });

  test('鍵生成→イベント情報入力→一括生成でQRコードグリッドが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });

      await page.getByLabel('イベントID').pressSequentially('event-2099');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByRole('button', { name: '一括生成' }).click();

      await expect(page.getByText(/生成結果（\d+件）/)).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('T-00001')).toBeVisible();
      await expect(page.getByRole('button', { name: 'SVGダウンロード' }).first()).toBeVisible();
    });
  });

  // issue #1082: 各チケットの QR を PNG でも保存でき、署名入りのチケット文字列に読み戻せる。
  test('生成したチケットQRをPNGでダウンロードでき、チケット文字列にデコードできる（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });

      await page.getByLabel('イベントID').pressSequentially('event-2099');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByRole('button', { name: '一括生成' }).click();
      await expect(page.getByText(/生成結果（\d+件）/)).toBeVisible({ timeout: 15000 });

      const downloadPromise = page.waitForEvent('download');
      // カードごとのボタンは名前が同じなので、チケットIDのグループ名で特定できることも確かめる。
      await page
        .getByRole('group', { name: 'チケット T-00001' })
        .getByRole('button', { name: 'PNGダウンロード' })
        .click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('ticket-T-00001.png');
      const path = await download.path();
      expect(path, 'download path should be defined').toBeTruthy();

      const result = await decodeDownloadedQrPng(page, path!);
      expect(result.width).toBe(result.height);
      expect(result.width).toBeGreaterThanOrEqual(512);
      expect(result.text).toMatch(/^event-2099\|T-00001\|/);
    });
  });

  // ──────────────────────────────────────────────────────────
  // 鍵インポートバリデーション
  // ──────────────────────────────────────────────────────────

  test('秘密鍵欄に公開鍵を貼り付けると適切なエラーを表示する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      // まず鍵ペアを生成して公開鍵を取得
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('公開鍵（検証スタッフへ共有）')).toBeVisible({ timeout: 10000 });

      // 2つ目のtextarea（readOnly）が公開鍵JWK
      const pubKeyJwk = await page.getByLabel('公開鍵（検証スタッフへ共有）').inputValue();

      await page.getByRole('button', { name: '既存の秘密鍵をインポート' }).click();
      await page.getByLabel('秘密鍵 JWK').fill(pubKeyJwk);
      // exact: true で「秘密鍵インポートを閉じる」との混同を防ぐ
      await page.getByRole('button', { name: 'インポート', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('公開鍵です');
    });
  });

  // ──────────────────────────────────────────────────────────
  // 生成→検証ラウンドトリップ（画像アップロード経由）
  // ──────────────────────────────────────────────────────────

  test('160px の上限サイズのチケット画像をそのままアップロードして検証できる', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByLabel('秘密鍵（主催者が保管）')).not.toHaveValue('');
      await page.getByLabel('イベントID').fill('event');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByLabel('参加者名 1').fill('a'.repeat(137));
      await page.getByRole('button', { name: '一括生成' }).click();

      const qr = page.getByTestId('qr-code-container').first();
      await expect(qr.locator('svg')).toHaveCount(1);
      await expect(qr).toHaveCSS('width', '160px');
      const image = await qr.screenshot();

      await page.getByRole('button', { name: '検証', exact: true }).click();
      await page.getByRole('button', { name: '画像アップロード' }).click();
      await expect(page.getByLabel('ファイルを選択')).toBeEnabled();
      await page.getByLabel('ファイルを選択').setInputFiles({
        name: 'ticket-160.png',
        mimeType: 'image/png',
        buffer: image,
      });
      await expect(page.getByText('有効なチケット', { exact: true })).toBeVisible({
        timeout: 15000,
      });
    });
  });

  test('QR を含まない小画像は読み取れないと表示する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByLabel('公開鍵（検証スタッフへ共有）')).not.toHaveValue('');
      const image = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 160;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 160, 160);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      await page.getByRole('button', { name: '検証', exact: true }).click();
      await page.getByRole('button', { name: '画像アップロード' }).click();
      await expect(page.getByLabel('ファイルを選択')).toBeEnabled();
      await page.getByLabel('ファイルを選択').setInputFiles({
        name: 'blank.png',
        mimeType: 'image/png',
        buffer: Buffer.from(image, 'base64'),
      });
      await expect(page.getByText('QRコードが見つかりませんでした', { exact: true })).toBeVisible();
    });
  });

  test('生成したQRを画像アップロードで検証すると有効と判定される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      // 1. 鍵ペア生成
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });

      // 2. イベント情報入力・QR生成
      await page.getByLabel('イベントID').pressSequentially('roundtrip-test');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByRole('button', { name: '一括生成' }).click();
      await expect(page.getByText(/生成結果（\d+件）/)).toBeVisible({ timeout: 15000 });

      // 3. 生成されたQR SVGをPNGに変換
      //    dangerouslySetInnerHTML で注入された SVG は data-testid="qr-code-container" の div 内にある。
      //    ページ上の他の SVG（アイコン等）と区別するため、このコンテナを使用して取得する。
      const pngBase64 = await page.evaluate((): Promise<string> => {
        return new Promise((resolve, reject) => {
          // QRカードのコンテナ内の SVG を取得
          const container = document.querySelector('[data-testid="qr-code-container"]');
          const svgEl = container?.querySelector('svg') as SVGSVGElement | null;
          if (!svgEl) {
            reject(new Error('QR SVG not found'));
            return;
          }

          // viewBox から実寸を取得して width/height を設定
          const vb = svgEl.getAttribute('viewBox');
          const dim = vb ? parseInt(vb.split(' ')[2]) : 200;
          const clone = svgEl.cloneNode(true) as SVGSVGElement;
          clone.setAttribute('width', String(dim));
          clone.setAttribute('height', String(dim));

          const svgStr = new XMLSerializer().serializeToString(clone);
          const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);

          const img = new Image();
          img.onload = () => {
            // jsQR が読み取れるよう十分な解像度で描画
            const size = 768;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, size, size);
            ctx.drawImage(img, 0, 0, size, size);
            resolve(canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, ''));
          };
          img.onerror = () => reject(new Error('SVG image load failed'));
          img.src = dataUrl;
        });
      });

      // 4. 検証タブに切替（公開鍵は handleGenerateKeys で verifyPubKeyStr に自動セット済み）
      await page.getByRole('button', { name: '検証' }).click();
      await expect(page.getByRole('heading', { name: '公開鍵' })).toBeVisible();

      // 5. 画像アップロードモードを選択
      await page.getByRole('button', { name: '画像アップロード' }).click();

      // 6. PNG を fileInput にセット（hidden input は setInputFiles で直接操作可能）
      const image = {
        name: 'ticket.png',
        mimeType: 'image/png',
        buffer: Buffer.from(pngBase64, 'base64'),
      };
      await page.getByLabel('ファイルを選択').setInputFiles(image);

      // 7. 検証結果を確認
      await expect(page.getByText('有効なチケット')).toBeVisible({ timeout: 15000 });
      await page.getByRole('button', { name: '再スキャン' }).click();
      await expect(page.getByText('有効なチケット')).not.toBeVisible();
      await page.getByLabel('ファイルを選択').setInputFiles(image);
      await expect(page.getByText('有効なチケット')).toBeVisible({ timeout: 15000 });
    });
  });

  test('日本語を含むイベント情報を画像アップロードで検証できる（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/qr-ticket', async (page) => {
      // 1. 鍵ペア生成
      await page.getByRole('button', { name: '鍵ペアを新規生成' }).click();
      await expect(page.getByText('秘密鍵（主催者が保管）')).toBeVisible({ timeout: 10000 });

      // 2. 日本語を含むイベント情報入力・QR生成
      await page.getByLabel('イベントID').pressSequentially('春 of プログラミング 2026');
      await page.getByLabel('参加者名 1').pressSequentially('山田 太郎');
      await page.getByLabel('有効期限').fill('2099-12-31T23:59');
      await page.getByRole('button', { name: '一括生成' }).click();
      await expect(page.getByText(/生成結果（\d+件）/)).toBeVisible({ timeout: 15000 });

      // 3. 生成されたQR SVGをPNGに変換
      //    dangerouslySetInnerHTML で注入された SVG は data-testid="qr-code-container" の div 内にある。
      //    ページ上の他の SVG（アイコン等）と区別するため、このコンテナを使用して取得する。
      const pngBase64 = await page.evaluate((): Promise<string> => {
        return new Promise((resolve, reject) => {
          // QRカードのコンテナ内の SVG を取得
          const container = document.querySelector('[data-testid="qr-code-container"]');
          const svgEl = container?.querySelector('svg') as SVGSVGElement | null;
          if (!svgEl) {
            reject(new Error('QR SVG not found'));
            return;
          }

          const vb = svgEl.getAttribute('viewBox');
          const dim = vb ? parseInt(vb.split(' ')[2]) : 200;
          const clone = svgEl.cloneNode(true) as SVGSVGElement;
          clone.setAttribute('width', String(dim));
          clone.setAttribute('height', String(dim));

          const svgStr = new XMLSerializer().serializeToString(clone);
          const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);

          const img = new Image();
          img.onload = () => {
            const size = 768;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, size, size);
            ctx.drawImage(img, 0, 0, size, size);
            resolve(canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, ''));
          };
          img.onerror = () => reject(new Error('SVG image load failed'));
          img.src = dataUrl;
        });
      });

      // 4. 検証タブに切替
      await page.getByRole('button', { name: '検証' }).click();

      // 5. 画像アップロードモードを選択
      await page.getByRole('button', { name: '画像アップロード' }).click();

      // 6. PNG を fileInput にセット
      await page.getByLabel('ファイルを選択').setInputFiles({
        name: 'ticket-ja.png',
        mimeType: 'image/png',
        buffer: Buffer.from(pngBase64, 'base64'),
      });

      // 7. 検証結果を確認（日本語が正しく表示されることも確認）
      await expect(page.getByText('有効なチケット')).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('春 of プログラミング 2026')).toBeVisible();
      await expect(page.getByText('山田 太郎')).toBeVisible();
    });
  });
});
