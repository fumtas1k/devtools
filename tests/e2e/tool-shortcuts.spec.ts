import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReactHydration, withProductionCsp } from './helpers';

/**
 * お気に入り・最近使ったツール（issue #1090、docs/decisions.md [211]）。
 * 保存・読み取りの細かい規則（件数・重複・壊れた値）は src/utils/__tests__/toolPrefs.test.ts。
 * ここでは画面の動き（ボタン・サイドバー・ドロワー・トップページ）と、保存される中身を確かめる。
 */

const FAVORITES_KEY = 'devtools:favorite-tools';
const RECENT_KEY = 'devtools:recent-tools';

async function readStorage(page: Page) {
  return page.evaluate(() => ({ ...localStorage }));
}

/** トップページは React island がないので hydration ではなく描画済みのカードで準備完了を見る */
async function gotoHome(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'すべて' })).toBeVisible();
}

async function openTool(page: Page, slug: string) {
  await page.goto(`/tools/${slug}`);
  await waitForReactHydration(page);
}

test.describe('お気に入り・最近使ったツール', () => {
  test('お気に入りに加えるとサイドバーとトップページに出て、外すと消える', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      const favorite = page.getByRole('button', { name: 'お気に入り', exact: true });
      await expect(favorite).toHaveAttribute('aria-pressed', 'false');
      await favorite.click();
      await expect(favorite).toHaveAttribute('aria-pressed', 'true');
      expect((await readStorage(page))[FAVORITES_KEY]).toBe('["base64"]');

      // 開いているツール自身はサイドバーのお気に入りに出さない
      const menu = page.getByRole('navigation', { name: 'ツール一覧' });
      await expect(menu.getByRole('heading', { name: 'お気に入り' })).toBeHidden();

      await openTool(page, 'url-encode');
      const favoritesGroup = menu.locator('[data-shortcut-group="favorites"]');
      await expect(favoritesGroup.getByRole('link')).toHaveText(['Base64 エンコード/デコード']);

      await gotoHome(page);
      const homeFavorites = page.getByRole('region', { name: 'お気に入り' });
      await expect(homeFavorites.getByRole('link')).toHaveCount(1);
      await expect(
        homeFavorites.getByRole('heading', { name: 'Base64 エンコード/デコード', level: 3 })
      ).toBeVisible();

      await openTool(page, 'base64');
      await page.getByRole('button', { name: 'お気に入り', exact: true }).click();
      await expect(page.getByRole('button', { name: 'お気に入り', exact: true })).toHaveAttribute(
        'aria-pressed',
        'false'
      );
      expect((await readStorage(page))[FAVORITES_KEY]).toBeUndefined();

      await gotoHome(page);
      await expect(page.getByRole('region', { name: 'お気に入り' })).toBeHidden();
    });
  });

  test('開いたツールが最近使ったツールに新しい順で出て、履歴を消せる', async ({ page }) => {
    await openTool(page, 'hash-calculator');
    await openTool(page, 'json-formatter');

    // サイドバー: 開いているツール（JSON整形）は除き、前に開いたツールを出す
    const menu = page.getByRole('navigation', { name: 'ツール一覧' });
    const recentGroup = menu.locator('[data-shortcut-group="recent"]');
    await expect(recentGroup.getByRole('link')).toHaveText(['ハッシュ生成']);

    await gotoHome(page);
    const homeRecent = page.getByRole('region', { name: '最近使ったツール' });
    await expect(homeRecent.getByRole('heading', { level: 3 })).toHaveText([
      'JSON整形・ビューア',
      'ハッシュ生成',
    ]);

    await homeRecent.getByRole('button', { name: '履歴を消す' }).click();
    await expect(homeRecent).toBeHidden();
    await expect(page.getByRole('searchbox', { name: 'ツールを検索' })).toBeFocused();
    expect((await readStorage(page))[RECENT_KEY]).toBeUndefined();
  });

  test('ツールを開いて戻ると、トップページとサイドバーに今開いたツールが出る', async ({ page }) => {
    // ブラウザが bfcache から戻した場合も描き直す（pageshow の persisted）。
    // Playwright の Chromium で bfcache が効くかは環境しだいなので、ここでは戻った後の表示だけを確かめる
    await gotoHome(page);
    await expect(page.getByRole('region', { name: '最近使ったツール' })).toBeHidden();
    await openTool(page, 'base64');
    await page.goBack();
    const homeRecent = page.getByRole('region', { name: '最近使ったツール' });
    await expect(homeRecent.getByRole('heading', { level: 3 })).toHaveText([
      'Base64 エンコード/デコード',
    ]);

    await openTool(page, 'hash-calculator');
    await openTool(page, 'base64');
    await page.goBack();
    await expect(page).toHaveURL(/\/tools\/hash-calculator\/?$/);
    const recentGroup = page
      .getByRole('navigation', { name: 'ツール一覧' })
      .locator('[data-shortcut-group="recent"]');
    await expect(recentGroup.getByRole('link')).toHaveText(['Base64 エンコード/デコード']);
  });

  test('トップページで検索している間は隠し、検索をやめると戻す', async ({ page }) => {
    await openTool(page, 'base64');
    await page.getByRole('button', { name: 'お気に入り', exact: true }).click();
    await gotoHome(page);

    const homeFavorites = page.getByRole('region', { name: 'お気に入り' });
    await expect(homeFavorites).toBeVisible();
    const search = page.getByRole('searchbox', { name: 'ツールを検索' });
    await search.fill('json');
    await expect(homeFavorites).toBeHidden();
    await page.getByRole('button', { name: '検索をクリア' }).click();
    await expect(homeFavorites).toBeVisible();
  });

  test('サイドバーで検索している間は隠す', async ({ page }) => {
    await openTool(page, 'hash-calculator');
    await openTool(page, 'base64');
    const menu = page.getByRole('navigation', { name: 'ツール一覧' });
    const recentHeading = menu.getByRole('heading', { name: '最近使ったツール' });
    await expect(recentHeading).toBeVisible();

    await menu.getByRole('searchbox', { name: 'ツールを検索' }).fill('json');
    await expect(recentHeading).toBeHidden();
    await menu.getByRole('button', { name: '検索をクリア' }).click();
    await expect(recentHeading).toBeVisible();
  });

  test('スマホのメニューにもお気に入りが出る', async ({ browser }) => {
    await withProductionCsp(
      browser,
      '/tools/base64',
      async (page) => {
        // スマホではボタンの文字を隠し、星だけを見せる（名前は読み上げ用に残る）
        const favorite = page.getByRole('button', { name: 'お気に入り', exact: true });
        await favorite.click();
        await expect(favorite).toHaveAttribute('aria-pressed', 'true');

        await gotoHome(page);
        await page.getByRole('button', { name: 'メニューを開く' }).click();
        const drawer = page.getByRole('dialog', { name: 'ナビゲーション' });
        const favoritesGroup = drawer.locator('[data-shortcut-group="favorites"]');
        await expect(favoritesGroup.getByRole('link')).toHaveText(['Base64 エンコード/デコード']);
      },
      { contextOptions: { viewport: { width: 390, height: 844 }, hasTouch: true } }
    );
  });

  test('保存するのはツールの slug だけで、入力した内容は保存しない', async ({ page }) => {
    await openTool(page, 'base64');
    await page.getByLabel('入力').fill('shortcut-secret-sample');
    await page.getByRole('button', { name: 'お気に入り', exact: true }).click();
    await expect(page.getByRole('button', { name: 'お気に入り', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    const stored = await readStorage(page);
    expect(stored).toEqual({ [FAVORITES_KEY]: '["base64"]', [RECENT_KEY]: '["base64"]' });
    expect(JSON.stringify(stored)).not.toContain('shortcut-secret-sample');
  });

  test('お気に入りと最近使ったツールを出したトップページに axe の違反がない', async ({ page }) => {
    await openTool(page, 'base64');
    await page.getByRole('button', { name: 'お気に入り', exact: true }).click();
    await openTool(page, 'hash-calculator');
    await gotoHome(page);
    await expect(page.getByRole('region', { name: 'お気に入り' })).toBeVisible();
    await expect(page.getByRole('region', { name: '最近使ったツール' })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) }))
    ).toEqual([]);
  });
});
