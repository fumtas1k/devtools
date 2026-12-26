import { test, expect } from '@playwright/test';
import { withProductionCsp } from './helpers';

/**
 * ツールページ末尾の関連ツール（issue #1089、docs/decisions.md [210]）。
 * 関連づけは src/data/tools.ts の relatedToolGroups。件数・順序の細かい規則は
 * src/data/__tests__/related-tools.test.ts で確かめ、ここでは表示と移動を確かめる。
 */
test.describe('関連ツール', () => {
  test('「このツールについて」の後に同じまとまりのツールへのリンクを出し、移動できる', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/cert-decoder', async (page) => {
      const related = page.getByRole('navigation', { name: '関連ツール' });
      await expect(related).toBeVisible();
      await expect(related.getByRole('link')).toHaveText([
        '鍵フォーマット変換',
        'CSR・鍵ペアジェネレータ',
        'SAMLデコーダ',
      ]);

      // 「このツールについて」より後ろに置く（SPEC.md 3.3）
      const info = page.locator('section', {
        has: page.getByRole('heading', { name: 'このツールについて' }),
      });
      const infoBox = (await info.boundingBox())!;
      const relatedBox = (await related.boundingBox())!;
      expect(relatedBox.y).toBeGreaterThanOrEqual(infoBox.y + infoBox.height);

      await related.getByRole('link', { name: '鍵フォーマット変換' }).click();
      await expect(page).toHaveURL(/\/tools\/key-converter\/?$/);
      await expect(
        page.getByRole('navigation', { name: '関連ツール' }).getByRole('link', {
          name: 'SSL/TLS証明書デコーダ',
        })
      ).toBeVisible();
    });
  });

  test('関連ツールのないページには出さない', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/contrast-matrix', async (page) => {
      await expect(page.getByRole('heading', { name: 'このツールについて' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: '関連ツール' })).toHaveCount(0);
    });
  });
});
