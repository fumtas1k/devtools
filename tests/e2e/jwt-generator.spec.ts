import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';

// jwt.io のサンプル（HS256, シークレット "your-256-bit-secret"）
const JWT_IO_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

test.describe('JWT生成（production CSP 適用）', () => {
  test('HS256 で jwt.io のサンプルと同じトークンを生成する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
      await page
        .getByLabel('Payload（JSON）')
        .fill('{"sub":"1234567890","name":"John Doe","iat":1516239022}');
      await page.getByLabel('シークレットキー').fill('your-256-bit-secret');
      await expect(page.getByLabel('生成されたJWT')).toHaveValue(JWT_IO_TOKEN);
      await expect(page.getByTestId('jwt-gen-announcement')).toHaveText(
        'HS256 でJWTを生成しました。'
      );
    });
  });

  test('JWTツール間を入力値を引き継がずに移動できる', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
      const main = page.getByRole('main');
      // 上部の「関連ツール:」のリンク。末尾の関連ツール一覧（[210]）にも同じ名前のリンクがあるので先頭を使う
      const decoderLink = main.getByRole('link', { name: 'JWTデコーダー', exact: true }).first();
      await expect(decoderLink).toBeVisible();
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByLabel('生成されたJWT')).not.toHaveValue('');
      await decoderLink.click();

      await expect(page).toHaveURL(/\/tools\/jwt-decoder\/?$/);
      await expect(page.getByLabel('JWTトークンを貼り付け')).toHaveValue('');
      await expect(
        main.getByText('キーを入力しない場合、署名は未検証です。', { exact: false })
      ).toBeVisible();
      await main.getByRole('link', { name: 'JWT生成', exact: true }).first().click();

      await expect(page).toHaveURL(/\/tools\/jwt-generator\/?$/);
      await expect(page.getByLabel('シークレットキー')).toHaveValue('');
    });
  });

  test('不正な Header はエラーにしてトークンを出さない', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
      await page.getByLabel('Payload（JSON）').fill('{"sub":"u1"}');
      await page.getByLabel('シークレットキー').fill('secret');
      await expect(page.getByLabel('生成されたJWT')).not.toHaveValue('');
      await page.getByLabel('Header（JSON）').fill('{"typ":');
      await expect(page.getByRole('alert')).toContainText('Header は JSON オブジェクト');
      await expect(page.getByLabel('生成されたJWT')).toHaveValue('');
    });
  });

  for (const alg of ['RS256', 'ES384']) {
    test(`${alg}: サンプルの鍵で生成したJWTをJWTデコーダーで検証できる`, async ({ browser }) => {
      let token = '';
      let publicKey = '';
      await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
        await page.getByLabel('アルゴリズム').selectOption(alg);
        await page.getByRole('button', { name: 'サンプルを入力' }).click();
        await expect(page.getByLabel('生成されたJWT')).not.toHaveValue('');
        await expect(page.getByLabel('公開鍵 PEM（検証用）')).toHaveValue(/BEGIN PUBLIC KEY/);
        token = await page.getByLabel('生成されたJWT').inputValue();
        publicKey = await page.getByLabel('公開鍵 PEM（検証用）').inputValue();
      });
      await withProductionCsp(browser, '/tools/jwt-decoder', async (page) => {
        await page.getByLabel('JWTトークンを貼り付け').fill(token);
        await page.getByLabel(`公開鍵 PEM（${alg.slice(0, 2)}*）`).fill(publicKey);
        await expect(page.getByTestId('jwt-announcement')).toContainText('署名: 有効');
        await expect(page.getByTestId('jwt-header')).toContainText(`"${alg}"`);
      });
    });
  }

  test('PKCS#1 形式の秘密鍵は変換を促すエラーにする', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
      await page.getByLabel('アルゴリズム').selectOption('RS256');
      await page.getByLabel('Payload（JSON）').fill('{"sub":"u1"}');
      await page
        .getByLabel('秘密鍵 PEM（PKCS#8）')
        .fill('-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----');
      await expect(page.getByRole('alert')).toContainText('PKCS#8');
      await expect(page.getByLabel('生成されたJWT')).toHaveValue('');
    });
  });

  test('クリアで入力を初期状態に戻す', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/jwt-generator', async (page) => {
      await page.getByRole('button', { name: 'サンプルを入力' }).click();
      await expect(page.getByLabel('生成されたJWT')).not.toHaveValue('');
      await page.getByRole('button', { name: 'クリア' }).click();
      await expect(page.getByLabel('Payload（JSON）')).toHaveValue('');
      await expect(page.getByLabel('シークレットキー')).toHaveValue('');
      await expect(page.getByLabel('生成されたJWT')).toHaveValue('');
    });
  });
});
