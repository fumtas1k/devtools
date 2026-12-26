import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';

// RFC 6238 Appendix B テストベクタの Base32 エンコード
// "12345678901234567890" → GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
const RFC_SECRET_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test.describe('TOTP/HOTP ジェネレータ（production CSP 適用）', () => {
  test('ページが正しくロードされ、シークレット入力・モードトグルが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await expect(page.getByLabel('Base32 シークレット')).toBeVisible();
      await expect(page.getByRole('button', { name: 'TOTP' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'HOTP' })).toBeVisible();
      await expect(page.getByRole('button', { name: '検証' })).toBeVisible();
    });
  });

  test('TOTP モードで Base32 シークレットを入力するとコードが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      await secretInput.fill(RFC_SECRET_BASE32);
      // コード表示エリアに 6 桁の数字が現れるまで待機
      await expect(
        page.getByRole('status').locator('span[aria-label*="現在のコード"]')
      ).not.toHaveText(/^[─\s]+$/);
    });
  });

  test('残り時間のバーに accessible name が付いている（#1091・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByLabel('Base32 シークレット').fill(RFC_SECRET_BASE32);
      await expect(page.getByRole('progressbar', { name: 'コードの残り時間' })).toHaveCount(1);
    });
  });

  test('TOTP モードで生成されるコードが 6 桁であることを確認する（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      await secretInput.fill(RFC_SECRET_BASE32);

      // コードが生成されるまで待機
      const codeSpan = page.getByRole('status').locator('span[aria-label*="現在のコード"]');
      await expect(codeSpan).not.toHaveText(/^[─\s]+$/, { timeout: 5000 });

      const labelText = await codeSpan.getAttribute('aria-label');
      // aria-label は "現在のコード: XXXXXX" 形式
      const code = labelText?.split(': ')[1] ?? '';
      expect(/^\d{6}$/.test(code)).toBe(true);
    });
  });

  test('シークレット表示/非表示トグルが動作する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      // 初期状態は password 型（非表示）
      await expect(secretInput).toHaveAttribute('type', 'password');

      // 「表示」ボタンをクリック
      await page.getByRole('button', { name: 'シークレットを表示する' }).click();
      await expect(secretInput).toHaveAttribute('type', 'text');

      // 「隠す」ボタンをクリック
      await page.getByRole('button', { name: 'シークレットを隠す' }).click();
      await expect(secretInput).toHaveAttribute('type', 'password');
    });
  });

  test('HOTP モードでコードを生成できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByRole('button', { name: 'HOTP' }).click();

      const secretInput = page.getByLabel('Base32 シークレット');
      await secretInput.fill(RFC_SECRET_BASE32);

      await page.getByRole('button', { name: 'コードを生成' }).click();

      // コード表示に数字が現れることを確認
      const codeSpan = page.getByRole('status').locator('span[aria-label*="現在のコード"]');
      const labelText = await codeSpan.getAttribute('aria-label');
      const code = labelText?.split(': ')[1] ?? '';
      expect(/^\d{6}$/.test(code)).toBe(true);
    });
  });

  test('不正な Base32 シークレットでエラーメッセージが表示される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByLabel('Base32 シークレット').fill('INVALID!SECRET');
      await expect(page.getByRole('alert')).toContainText('有効な Base32 形式');
    });
  });

  test('検証モードで有効なコードを検証できる（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      // まず TOTP モードでコードを取得
      await page.getByLabel('Base32 シークレット').fill(RFC_SECRET_BASE32);
      const codeSpan = page.getByRole('status').locator('span[aria-label*="現在のコード"]');
      await expect(codeSpan).not.toHaveText(/^[─\s]+$/, { timeout: 5000 });
      const labelText = await codeSpan.getAttribute('aria-label');
      const currentCode = labelText?.split(': ')[1] ?? '';

      // 検証モードに切り替え
      await page.getByRole('button', { name: '検証' }).click();
      await page.getByLabel('検証するコードを入力').fill(currentCode);
      await page.getByRole('button', { name: '検証する' }).click();

      // 有効 or 無効の結果テキストが直接表示されることを確認する。
      // 旧実装は `or` fallback により aria-live 要素が存在するだけで pass していたため
      // 「結果表示が消えても test が通る」silent regression を許していた。
      const verifyResult = page.locator('[aria-live="assertive"]');
      await expect(verifyResult).toContainText(/有効|無効/, { timeout: 5000 });
    });
  });

  test('ランダム生成ボタンで Base32 シークレットが生成されコードが計算される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      // まずクリアして空の状態から生成を確認
      await page.getByRole('button', { name: 'クリア' }).click();
      await expect(secretInput).toHaveValue('');

      await page.getByRole('button', { name: /ランダム生成/ }).click();

      // 生成された secret は 32 文字 (= 20 byte、Base32 アルファベットのみ、padding なし)
      const generated = await secretInput.inputValue();
      expect(generated).toMatch(/^[A-Z2-7]{32}$/);

      // 生成された secret で TOTP コードが計算されること（valid な Base32 形式である陽性対照）
      const codeSpan = page.getByRole('status').locator('span[aria-label*="現在のコード"]');
      await expect(codeSpan).not.toHaveText(/^[─\s]+$/, { timeout: 5000 });
    });
  });

  test('ランダム生成を連続クリックすると異なる secret が生成される（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      const generateBtn = page.getByRole('button', { name: /ランダム生成/ });

      await generateBtn.click();
      const first = await secretInput.inputValue();
      await generateBtn.click();
      const second = await secretInput.inputValue();

      // crypto.getRandomValues が固定値を返したら同一値になる silent regression を検知
      expect(first).not.toBe(second);
      expect(first).toMatch(/^[A-Z2-7]{32}$/);
      expect(second).toMatch(/^[A-Z2-7]{32}$/);
    });
  });

  test('マスク状態でランダム生成すると視覚 / SR フィードバックが出る（#426・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      // 既定は showSecret=false（type="password" のマスク状態）であることを確認
      await expect(secretInput).toHaveAttribute('type', 'password');

      await page.getByRole('button', { name: /ランダム生成/ }).click();

      // 視覚フィードバック: 入力欄に一時ハイライト class が付く
      await expect(secretInput).toHaveClass(/input-flash/);
      // SR フィードバック: aria-live 領域に再生成の announce が出る
      await expect(page.getByText('シークレットを再生成しました')).toBeVisible();
    });
  });

  test('HOTP モードでランダム生成すると counter が 0 にリセットされる（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByRole('button', { name: 'HOTP' }).click();

      const counterInput = page.getByLabel('カウンタ');
      await counterInput.fill('42');
      await expect(counterInput).toHaveValue('42');

      await page.getByRole('button', { name: /ランダム生成/ }).click();

      await expect(counterInput).toHaveValue('0');
    });
  });

  test('検証モードで Cmd/Ctrl+Enter で検証が発火する（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      // TOTP モードで現在のコードを取得
      await page.getByLabel('Base32 シークレット').fill(RFC_SECRET_BASE32);
      const codeSpan = page.getByRole('status').locator('span[aria-label*="現在のコード"]');
      await expect(codeSpan).not.toHaveText(/^[─\s]+$/, { timeout: 5000 });
      const labelText = await codeSpan.getAttribute('aria-label');
      const currentCode = labelText?.split(': ')[1] ?? '';

      // 検証モードへ切替 → input にコード入力 → Enter ボタンを押さずキーボードショートカットで発火
      await page.getByRole('button', { name: '検証' }).click();
      const verifyInput = page.getByLabel('検証するコードを入力');
      await verifyInput.fill(currentCode);
      const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
      await verifyInput.press(`${modifier}+Enter`);

      const verifyResult = page.locator('[aria-live="assertive"]');
      await expect(verifyResult).toContainText(/有効|無効/, { timeout: 5000 });
    });
  });

  test('検証モードで input が空の状態の Cmd/Ctrl+Enter は検証を発火しない（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByLabel('Base32 シークレット').fill(RFC_SECRET_BASE32);
      await page.getByRole('button', { name: '検証' }).click();

      // 空のまま Cmd/Ctrl+Enter を押下
      const verifyInput = page.getByLabel('検証するコードを入力');
      await verifyInput.focus();
      const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
      await verifyInput.press(`${modifier}+Enter`);

      // 結果が表示されないこと（disabled guard が効いている）。
      // `toHaveCount(0)` は要素「存在しない」を即時評価するため、guard を外した場合の
      // `setVerificationResult` async 反映を確実に観測できるよう待機してから assert する。
      await page.waitForTimeout(300);
      const verifyResult = page.locator('[aria-live="assertive"]');
      await expect(verifyResult).toHaveCount(0);
    });
  });

  test('発行者名・アカウント両方入力時のみ otpauth URI が生成される（CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const uriOutput = page.getByLabel('otpauth URI');
      // 初期状態: 発行者名・アカウントが未入力なので URI は空 + 案内テキストが出る
      await expect(uriOutput).toHaveValue('');
      await expect(page.getByText('発行者名とアカウントを両方入力すると')).toBeVisible();

      // 片方だけでは URI は出ない
      await page.getByLabel('発行者名').fill('MyService');
      await expect(uriOutput).toHaveValue('');

      // 両方入力で初めて URI が生成される
      await page.getByLabel('アカウント').fill('alice@example.com');
      await expect(uriOutput).toHaveValue(/^otpauth:\/\/totp\/MyService%3Aalice%40example\.com\?/);
    });
  });

  test('無効な Base32 入力時はヒントメッセージが表示されない（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      // 無効な Base32 を入力。ヒントは「発行者名・アカウント未入力」用なので
      // secret エラー時に出てはいけない。旧実装は `!otpauthUri` 条件で広く出していた
      // ため本テストが silent regression を検知する。
      await page.getByLabel('Base32 シークレット').fill('INVALID!');
      await expect(page.getByText('発行者名とアカウントを両方入力すると')).not.toBeVisible();
    });
  });

  test('発行者名・アカウント空のとき fallback で MyApp / user@example.com を埋めない（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      // secret はデフォルトで入っている状態。issuer / account は空。
      const uriOutput = page.getByLabel('otpauth URI');
      const value = await uriOutput.inputValue();
      // 旧実装は `MyApp` / `user@example.com` を fallback として埋めて URI を完成形に
      // していたため、本テストが silent regression を検知する。
      expect(value).not.toContain('MyApp');
      expect(value).not.toContain('user@example.com');
    });
  });

  test('発行者名にコロンを入力するとエラーが表示される（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByLabel('発行者名').fill('bad:issuer');
      await expect(page.getByRole('alert')).toContainText('コロン');
    });
  });

  test('otpauth:// URI を読み込むと各欄に反映される（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const importInput = page.getByLabel('otpauth:// URI から読み込む（任意）');
      await importInput.fill(
        'otpauth://totp/MyService:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=MyService&digits=8&period=60'
      );
      await page.getByRole('button', { name: '読み込む' }).click();

      await expect(page.getByLabel('Base32 シークレット')).toHaveValue('JBSWY3DPEHPK3PXP');
      await expect(page.getByLabel('発行者名')).toHaveValue('MyService');
      await expect(page.getByLabel('アカウント')).toHaveValue('alice@example.com');
      await expect(page.getByRole('button', { name: '8桁' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect(page.getByRole('button', { name: '60秒' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      // secret を含む URI は入力欄に残さない
      await expect(importInput).toHaveValue('');
      await expect(page.getByLabel('otpauth URI')).toHaveValue(
        /^otpauth:\/\/totp\/MyService%3Aalice%40example\.com\?secret=JBSWY3DPEHPK3PXP&.*digits=8&period=60$/
      );
    });
  });

  test('非対応の値を含む URI はエラーになり、各欄を変えない（陽性対照・CSP 違反なし）', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page
        .getByLabel('otpauth:// URI から読み込む（任意）')
        .fill('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=10');
      await page.getByRole('button', { name: '読み込む' }).click();
      await expect(page.getByRole('alert')).toContainText('digits=10');
      await expect(page.getByLabel('Base32 シークレット')).toHaveValue(RFC_SECRET_BASE32);
    });
  });

  test('QR コードは押したときだけ表示される（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      await page.getByLabel('発行者名').fill('MyService');
      await page.getByLabel('アカウント').fill('alice@example.com');
      await expect(page.getByLabel('otpauth URI')).not.toHaveValue('');

      const qr = page.getByTestId('totp-qr-container').locator('svg');
      await expect(qr).toHaveCount(0);

      await page.getByRole('button', { name: 'QR コードを表示' }).click();
      await expect(page.getByRole('img', { name: 'otpauth URI の QR コード' })).toBeVisible();

      await page.getByRole('button', { name: 'QR コードを隠す' }).click();
      await expect(qr).toHaveCount(0);
    });
  });

  test('クリアボタンでシークレット入力が消える（CSP 違反なし）', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/totp-hotp', async (page) => {
      const secretInput = page.getByLabel('Base32 シークレット');
      await secretInput.fill(RFC_SECRET_BASE32);
      await page.getByRole('button', { name: 'クリア' }).click();
      await expect(secretInput).toHaveValue('');
    });
  });
});
