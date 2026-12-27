import { test, expect, type Page } from '@playwright/test';
import { withProductionCsp } from './helpers';

/**
 * 入力のあるツールのクリアボタン（issue #1087）。
 *
 * クリアは入力があるときだけ出し、押すと入力と結果を消して、主な入力欄へフォーカスを戻す
 * （押したボタンは消えるため、フォーカスが body に落ちないようにする）。初期表示には出さない。
 */

const clearButton = (page: Page) => page.getByRole('button', { name: 'クリア', exact: true });

test.describe('クリアボタン', () => {
  test('SSL/TLS証明書デコーダ: 証明書と解析結果を消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/cert-decoder', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByText('サブジェクト (Subject)').first()).toBeVisible();

      await clearButton(page).click();
      const input = page.getByLabel('証明書を貼り付け');
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(page.getByText('サブジェクト (Subject)')).toHaveCount(0);
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('鍵フォーマット変換: 鍵と変換結果を消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/key-converter', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'RSA公開鍵のサンプル' }).click();
      await expect(page.getByLabel('PEM', { exact: true })).toBeVisible();

      await clearButton(page).click();
      const input = page.getByLabel('鍵を貼り付け');
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(page.getByLabel('PEM', { exact: true })).toHaveCount(0);
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('CSR ジェネレータ（生成）: Subject・SAN を消し、鍵の方式は残す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/csr-generator', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      const ecdsa = page.getByRole('button', { name: 'ECDSA', exact: true });
      await ecdsa.click();
      await page.getByLabel('CN（コモンネーム）').fill('example.jp');
      await page.getByRole('button', { name: '＋ SAN を追加' }).click();

      await clearButton(page).click();
      const cn = page.getByLabel('CN（コモンネーム）');
      await expect(cn).toHaveValue('');
      await expect(cn).toBeFocused();
      await expect(page.locator('[id^="csr-san-"]')).toHaveCount(1);
      // 鍵の方式は設定として残す
      await expect(ecdsa).toHaveAttribute('aria-pressed', 'true');
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('CSR ジェネレータ（解析）: CSR と解析結果を消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/csr-generator', async (page) => {
      await page.getByRole('button', { name: '既存 CSR を解析' }).click();
      await expect(clearButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByText('署名検証: OK')).toBeVisible({ timeout: 10_000 });

      await clearButton(page).click();
      const input = page.getByLabel('CSR を貼り付け');
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(page.getByText('署名検証: OK')).toHaveCount(0);
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('CIDR計算機（重複検出）: 一覧と結果をすぐ消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/cidr-calculator', async (page) => {
      await page.getByRole('button', { name: '重複検出' }).click();
      await expect(clearButton(page)).toHaveCount(0);
      const list = page.getByLabel('CIDR 一覧（1 行 1 CIDR）');
      await list.fill('10.0.0.0/8\n10.1.0.0/16');
      const result = page.getByRole('region', { name: '重複検出結果' });
      await expect(result).toBeVisible();

      await clearButton(page).click();
      await expect(list).toHaveValue('');
      await expect(list).toBeFocused();
      await expect(result).toHaveCount(0);
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('CIDR計算機: 3 モードの入力をまとめて消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/cidr-calculator', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      // 分割・重複検出にも入力してから、計算モードでクリアする
      await page.getByRole('button', { name: '重複検出' }).click();
      await page.getByLabel('CIDR 一覧（1 行 1 CIDR）').fill('10.0.0.0/8');
      await page.getByRole('button', { name: '分割', exact: true }).click();
      await page.getByLabel('分割先 prefix 長').fill('26');
      await page.getByRole('button', { name: '計算', exact: true }).click();
      await page.getByLabel('CIDR', { exact: true }).fill('192.168.1.0/24');
      await expect(page.getByRole('region', { name: '計算結果' })).toBeVisible();

      await clearButton(page).click();
      const input = page.getByLabel('CIDR', { exact: true });
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(page.getByRole('region', { name: '計算結果' })).toHaveCount(0);
      await expect(clearButton(page)).toHaveCount(0);

      // ほかのモードの入力も一緒に消えている
      await page.getByRole('button', { name: '重複検出' }).click();
      await expect(page.getByLabel('CIDR 一覧（1 行 1 CIDR）')).toHaveValue('');
      await page.getByRole('button', { name: '分割', exact: true }).click();
      await expect(page.getByLabel('分割先 prefix 長')).toHaveValue('');
    });
  });

  test('DSN ビルダ: URI とフォームを初期状態に戻す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/dsn-builder', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      await page.getByLabel('スキーム').selectOption('mysql');
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByLabel('ユーザー名')).not.toHaveValue('');

      await clearButton(page).click();
      const uri = page.getByLabel('接続 URI');
      await expect(uri).toHaveValue('');
      await expect(uri).toBeFocused();
      await expect(page.getByLabel('ユーザー名')).toHaveValue('');
      await expect(page.getByLabel('スキーム')).toHaveValue('postgresql');
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('QRコード生成: テキストとプレビューを消し、誤り訂正レベルは残す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/qr-code', async (page) => {
      await expect(clearButton(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'H', exact: true }).click();
      await page.getByLabel('テキスト / URL').fill('https://example.com');
      await expect(page.getByTestId('qr-code-container')).toBeVisible();

      await clearButton(page).click();
      const input = page.getByLabel('テキスト / URL');
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(page.getByTestId('qr-code-container')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'H', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await expect(clearButton(page)).toHaveCount(0);
    });
  });

  test('GS1 DataBar 生成: カードごとに GTIN と AI フィールドを消す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/gs1-databar', async (page) => {
      const clear1 = page.getByRole('button', { name: 'バーコード 1 をクリア' });
      await expect(clear1).toHaveCount(0);
      const gtin = page.getByLabel('GTIN-14（先頭13桁）').first();
      await gtin.fill('0498700000001');
      await page.getByLabel('AI フィールド値 1').first().fill('261231');
      // AI コードの変更とフィールドの追加も既定へ戻ることを確かめる
      await page.getByLabel('AI コード 1').first().selectOption('11');
      await page.getByRole('button', { name: '+ フィールド追加' }).first().click();
      await expect(page.getByLabel('AI コード 3').first()).toBeVisible();

      await clear1.click();
      await expect(gtin).toHaveValue('');
      await expect(gtin).toBeFocused();
      await expect(page.getByLabel('AI フィールド値 1').first()).toHaveValue('');
      await expect(page.getByLabel('AI コード 1').first()).toHaveValue('17');
      await expect(page.getByLabel('AI コード 2').first()).toHaveValue('10');
      await expect(page.getByLabel('AI コード 3')).toHaveCount(0);
      await expect(clear1).toHaveCount(0);
    });
  });
  // 既存のクリアにも同じくフォーカスを戻す（issue #1108。ULID / UUID v7 の解析は各ツールの spec で確認済み）
  const focusCases: {
    name: string;
    path: string;
    inputId: string;
    value: string;
    initiallyVisible?: boolean;
  }[] = [
    { name: 'JANコード', path: '/tools/jan-code', inputId: 'jan-input', value: '491234567890' },
    {
      name: 'JWTデコーダー',
      path: '/tools/jwt-decoder',
      inputId: 'jwt-input',
      value: 'eyJhbGciOiJIUzI1NiJ9.e30.x',
    },
    {
      name: 'JWT生成',
      path: '/tools/jwt-generator',
      inputId: 'jwt-gen-payload',
      value: '{"sub":"1"}',
    },
    { name: 'SAMLデコーダ', path: '/tools/saml-decoder', inputId: 'saml-input', value: 'PHNhbWw+' },
    {
      name: 'シークレットスクラバー',
      path: '/tools/secret-scrubber',
      inputId: 'secret-scrubber-input',
      value: 'password=example',
    },
    {
      name: 'TOTP/HOTP',
      path: '/tools/totp-hotp',
      inputId: 'totp-secret',
      value: 'JBSWY3DPEHPK3PXP',
      // 初期表示でサンプルのシークレットが入っているため、最初からクリアが出ている
      initiallyVisible: true,
    },
  ];

  for (const c of focusCases) {
    test(`${c.name}: クリア後に入力欄へフォーカスを戻す`, async ({ browser }) => {
      await withProductionCsp(browser, c.path, async (page) => {
        await expect(clearButton(page)).toHaveCount(c.initiallyVisible ? 1 : 0);
        const input = page.locator(`#${c.inputId}`);
        await input.fill(c.value);
        await expect(clearButton(page)).toHaveCount(1);

        await clearButton(page).click();
        await expect(input).toHaveValue('');
        await expect(input).toBeFocused();
        await expect(clearButton(page)).toHaveCount(0);
      });
    });
  }
});
