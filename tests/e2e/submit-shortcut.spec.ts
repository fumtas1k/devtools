import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { withProductionCsp } from './helpers';

/**
 * ボタンで実行するツールの Cmd/Ctrl+Enter（issue #1088）。
 *
 * 入力欄で Control+Enter（macOS では Meta+Enter も同じ扱い）を押すと主ボタンと同じ処理を実行し、
 * 主ボタンには aria-keyshortcuts を付ける。陽性対照として、修飾キーなしの Enter では実行しないこと、
 * 実行できない状態（比較する JSON が片方だけ）では実行しないことも確かめる。
 */

const SHORTCUT_KEYS = 'Meta+Enter Control+Enter';

async function expectShortcutOnButton(page: Page, name: string) {
  await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-keyshortcuts',
    SHORTCUT_KEYS
  );
}

test.describe('Cmd/Ctrl+Enter で主ボタンと同じ処理を実行する', () => {
  test('ハッシュ生成: テキスト欄から生成する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/hash-calculator', async (page) => {
      await expectShortcutOnButton(page, 'ハッシュを生成');
      const input = page.getByRole('textbox', { name: 'テキスト' });
      await input.fill('abc');
      // 修飾キーなしの Enter は改行で、生成しない
      await input.press('Enter');
      await expect(input).toHaveValue('abc\n');
      await expect(page.getByTestId('hash-SHA-256')).toHaveCount(0);
      await input.fill('abc');
      await input.press('Control+Enter');
      await expect(input).toHaveValue('abc');
      await expect(page.getByTestId('hash-SHA-256')).toContainText(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
      );
    });
  });

  test('JSON差分比較: どちらの欄からも比較し、片方が空なら比較しない', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/json-diff', async (page) => {
      await expectShortcutOnButton(page, '比較する');
      const before = page.getByLabel('変更前のJSON');
      const after = page.getByLabel('変更後のJSON');
      const status = page.getByRole('region', { name: '比較結果' }).getByRole('status');
      await before.fill('{"a":1}');
      await before.press('Control+Enter');
      await expect(status).toHaveText('2つのJSONを入力して比較してください。');
      await after.fill('{"a":2}');
      await after.press('Control+Enter');
      await expect(status).toHaveText('差分 1 件');
    });
  });

  test('MCP 設定リスクインスペクタ: 設定 JSON 欄から確認する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/mcp-config-inspector', async (page) => {
      await expectShortcutOnButton(page, '確認する');
      const input = page.getByLabel('MCP設定 JSON');
      await input.fill('{"mcpServers":{"keep":{"command":"node"}}}');
      await input.press('Control+Enter');
      await expect(page.getByLabel('確認結果')).toContainText('keep');
    });
  });

  test('WebAuthn レスポンス解析: RP ID 欄から解析する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/webauthn-decoder', async (page) => {
      await expectShortcutOnButton(page, '解析する');
      await page.getByRole('button', { name: '登録の合成サンプル' }).click();
      await page.getByLabel('想定 RP ID（任意）').press('Control+Enter');
      await expect(page.getByRole('region', { name: '解析結果' })).toContainText('webauthn.create');
    });
  });

  test('SAMLデコーダ: 公開証明書欄から署名を検証する', async ({ browser }) => {
    const fixture = (name: string) => readFileSync(`tests/fixtures/saml-signature/${name}`, 'utf8');
    await withProductionCsp(browser, '/tools/saml-decoder', async (page) => {
      await page.getByLabel(/SAMLResponse \/ SAMLRequest を貼り付け/).fill(fixture('multiple.xml'));
      await expectShortcutOnButton(page, '署名を検証する');
      const certificate = page.getByLabel('公開証明書（PEM）');
      await certificate.fill(fixture('certificate.pem'));
      await certificate.press('Control+Enter');
      await expect(page.getByRole('list', { name: '署名検証の結果' })).toContainText(
        '指定証明書の公開鍵で Assertion 2［_second］の署名が一致'
      );
    });
  });

  test('SAMLデコーダ: 秘密鍵欄から復号する', async ({ browser }) => {
    const read = (name: string) => readFileSync(`tests/fixtures/saml-encryption/${name}`, 'utf8');
    await withProductionCsp(browser, '/tools/saml-decoder', async (page) => {
      await page
        .getByLabel(/SAMLResponse \/ SAMLRequest を貼り付け/)
        .fill(read('xmlsec-aes128.xml'));
      await page.getByLabel('復号する Assertion').selectOption('0');
      await expectShortcutOnButton(page, '復号する');
      const key = page.getByLabel('秘密鍵（PKCS#8 PEM）');
      await key.fill(read('trial-key.pem'));
      await key.press('Control+Enter');
      await expect(
        page.getByRole('heading', { name: '暗号化された Assertion 1 の復号結果（署名未検証）' })
      ).toBeVisible();
    });
  });

  test('CSR ジェネレータ: Subject 欄から生成し、CN も SAN もなければ生成しない', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/csr-generator', async (page) => {
      await expectShortcutOnButton(page, 'CSR と鍵ペアを生成');
      // 生成中はボタン名が変わるため、名前ではなく属性で特定する
      const button = page.locator('button[aria-keyshortcuts]');
      const organization = page.getByLabel('O（組織名）');
      await organization.fill('Example');
      await organization.press('Control+Enter');
      // keydown の state 更新は同期で反映されるので、2 フレーム待てば生成の開始（aria-busy）は描画済み
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      // 自動で待つ assertion だと生成が終わるまで待って通ってしまうため、その時点の値を見る
      expect(await button.getAttribute('aria-busy')).toBeNull();
      await expect(button).toHaveText('CSR と鍵ペアを生成');
      await expect(page.getByLabel('CSR（PKCS#10 / PEM）')).toHaveCount(0);
      const cn = page.getByLabel('CN（コモンネーム）');
      await cn.fill('example.jp');
      await cn.press('Control+Enter');
      await expect(page.getByLabel('CSR（PKCS#10 / PEM）')).toHaveValue(
        /BEGIN CERTIFICATE REQUEST/,
        { timeout: 15_000 }
      );
    });
  });
});
