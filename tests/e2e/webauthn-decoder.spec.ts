import { test, expect } from '@playwright/test';
import { waitForReactHydration } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/tools/webauthn-decoder');
  await waitForReactHydration(page);
});

test('合成登録・認証レスポンスと RP ID を解析する', async ({ page }) => {
  const result = page.getByRole('region', { name: '解析結果' });
  const inputs = page.getByRole('group', { name: '解析するレスポンスとRP ID' });
  await inputs.getByRole('button', { name: '登録の合成サンプル' }).click();
  await expect(inputs.getByLabel('想定 RP ID（任意）')).toHaveValue('example.test');
  await page.getByRole('button', { name: '解析する' }).click();
  await expect(result).toContainText('webauthn.create');
  await expect(result).toContainText('https://example.test');
  await expect(result).toContainText('UP（ユーザーの存在）: あり');
  await expect(result).toContainText('UV（ユーザー検証）: あり');
  await expect(result).toContainText('BE（バックアップ可能）: あり');
  await expect(result).toContainText('BS（バックアップ済み）: あり');
  const row = (label: string) =>
    result.locator('div').filter({ has: page.getByRole('term').getByText(label, { exact: true }) });
  await expect(row('attestation の fmt').getByRole('definition')).toHaveText('none');
  await expect(result).toContainText('c3ludGhldGljLWNoYWxsZW5nZS0wMTIzNDU2Nzg5YWI');
  await expect(result).toContainText('wMHCw8TFxsfIycrLzM3Ozw');
  await expect(result).toContainText('00112233-4455-6677-8899-aabbccddeeff');
  await expect(result).toContainText('ES256（COSE -7）・EC2・P-256');
  await expect(result.getByText('一致', { exact: true })).toBeVisible();
  await page.getByLabel('想定 RP ID（任意）').fill('other.test');
  await page.getByRole('button', { name: '解析する' }).click();
  await expect(result).toContainText('不一致');
  await inputs.getByRole('button', { name: '認証の合成サンプル' }).click();
  await expect(inputs.getByLabel('想定 RP ID（任意）')).toHaveValue('example.test');
  await page.getByLabel('想定 RP ID（任意）').fill('other.test');
  await page.getByRole('button', { name: '解析する' }).click();
  await expect(result).toContainText('webauthn.get');
  await expect(row('credential ID（レスポンスの id）').getByRole('definition')).toHaveText(
    'wMHCw8TFxsfIycrLzM3Ozw'
  );
  await expect(result).not.toContainText('AAGUID');
  await expect(result.getByText('不一致', { exact: true })).toBeVisible();
});

test('解析結果をテキストでコピーし、クリアで入力と結果を消す', async ({ page }) => {
  const inputs = page.getByRole('group', { name: '解析するレスポンスとRP ID' });
  const result = page.getByRole('region', { name: '解析結果' });
  await expect(page.getByRole('button', { name: 'クリア' })).toHaveCount(0);
  await inputs.getByRole('button', { name: '登録の合成サンプル' }).click();
  await page.getByRole('button', { name: '解析する' }).click();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await result.getByRole('button', { name: '解析結果をコピー' }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain('AAGUID: 00112233-4455-6677-8899-aabbccddeeff\n公開鍵の方式: ES256（COSE -7）');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('RP ID 照合: 一致');
  expect(copied).toContain('BS（バックアップ済み）: あり');
  await page.getByRole('button', { name: 'クリア' }).click();
  await expect(inputs.getByLabel('レスポンス JSON（必須）')).toHaveValue('');
  await expect(inputs.getByLabel('想定 RP ID（任意）')).toHaveValue('');
  await expect(result).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'クリア' })).toHaveCount(0);
  await expect(inputs.getByLabel('レスポンス JSON（必須）')).toBeFocused();
});

test('スマホではレスポンスのラベル直下にサンプル2つをまとめる', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  const inputs = page.getByRole('group', { name: '解析するレスポンスとRP ID' });
  const label = (await inputs.getByText('レスポンス JSON（必須）', { exact: true }).boundingBox())!;
  const registration = (await inputs
    .getByRole('button', { name: '登録の合成サンプル' })
    .boundingBox())!;
  const authentication = (await inputs
    .getByRole('button', { name: '認証の合成サンプル' })
    .boundingBox())!;
  const field = (await inputs.getByLabel('レスポンス JSON（必須）').boundingBox())!;
  expect(registration.y).toBeGreaterThanOrEqual(label.y + label.height);
  expect(Math.abs(registration.y - authentication.y)).toBeLessThanOrEqual(1);
  expect(authentication.y + authentication.height).toBeLessThanOrEqual(field.y);
  expect(authentication.x + authentication.width).toBeLessThanOrEqual(field.x + field.width + 1);
});

test('入力の案内と診断へのリンクを表示する', async ({ page }) => {
  const guide = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'このツールについて' }) });
  await expect(guide).toContainText('テスト環境のレスポンス JSON 全体');
  await expect(guide).toContainText('パスワードや秘密鍵は入力しない');
  await expect(guide).toContainText('許可リスト');
  await expect(guide).toContainText('UV');
  await expect(guide.getByRole('link', { name: 'パスキー環境診断' })).toHaveAttribute(
    'href',
    '/tools/passkey-diagnostics'
  );
  await expect(
    page.getByText(
      '入力は送信・保存しません。署名、challenge、認証の正当性を検証するものではありません。'
    )
  ).toBeVisible();
});

test('不正入力をエラーにし、出力をテキストとして扱う', async ({ page }) => {
  await page.getByLabel('レスポンス JSON（必須）').fill('{');
  await page.getByRole('button', { name: '解析する' }).click();
  await expect(page.getByRole('alert')).toContainText('JSON が不正');
  await page.getByRole('button', { name: '認証の合成サンプル' }).click();
  const client = btoa(
    JSON.stringify({ type: 'webauthn.get', origin: '<img src=x onerror=alert(1)>' })
  )
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const sample = JSON.parse(await page.getByLabel('レスポンス JSON（必須）').inputValue());
  sample.response.clientDataJSON = client;
  await page.getByLabel('レスポンス JSON（必須）').fill(JSON.stringify(sample));
  await page.getByRole('button', { name: '解析する' }).click();
  await expect(page.getByRole('region', { name: '解析結果' })).toContainText(
    '<img src=x onerror=alert(1)>'
  );
  await expect(page.getByRole('region', { name: '解析結果' }).locator('img')).toHaveCount(0);
});
