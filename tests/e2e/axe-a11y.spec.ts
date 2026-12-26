import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readdirSync } from 'node:fs';
import { withProductionCsp } from './helpers';

/**
 * 全ページに axe-core による自動アクセシビリティ検査をかける（issue #1091、docs/decisions.md [207]）。
 *
 * 個別の a11y E2E（ラベル・live region・フォーカス・タップ領域など）は機能ごとに書いているが、
 * ページを増やしたときやスタイルを変えたときに、ラベル漏れ・ARIA の誤用・文字のコントラスト不足などを
 * 全ページで機械的に拾う仕組みがなかった。初期表示の状態を PC とスマホの両方で検査する。
 * 入力後や非同期の描画（QR・図・TOTP のコードなど）のあとに出る要素は対象外で、各ツールの spec で確かめる。
 *
 * 対象のルールは WCAG 2.0 / 2.1 / 2.2 の A・AA のタグが付いたもの。axe の best-practice
 * （landmark の重複など、WCAG の達成基準ではないもの）は含めない。
 *
 * 陽性対照（検知器が機能することの確認）: 末尾の describe で、ラベルのない入力欄とコントラストの
 * 足りない文字を実ページに差し込み、同じ `runAxe` がそれぞれ違反として返すことを確かめる。
 */

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const TOOL_SLUGS = readdirSync('src/pages/tools')
  .filter((f) => f.endsWith('.astro'))
  .map((f) => f.replace('.astro', ''));

/** React island を持たない静的ページ（hydration を待たない） */
const STATIC_PAGES = [
  { name: 'トップ', path: '/' },
  { name: 'このサイトについて', path: '/about' },
  { name: 'プライバシーポリシー', path: '/privacy' },
  { name: '404', path: '/this-path-does-not-exist-axe' },
];

/**
 * 検査から外す要素（ツール slug → セレクタ）。足すときは理由を書き、docs/decisions.md [207] にも記録する。
 * - contrast-matrix: 各セルの「サンプル」は、入力された色の組み合わせがどう見えるかを示す見本で、
 *   コントラストが足りない組み合わせを見せること自体が目的。比率と AA / AAA の判定は同じセルに文字で出している
 *   （exclude は中の要素を全ルールから外すので、見本の中には操作できる要素や情報を置かない前提）
 */
const EXCLUDES: Record<string, string[]> = {
  'contrast-matrix': ['[data-cell-preview]'],
};

const VIEWPORTS = [
  { name: 'PC', contextOptions: undefined },
  { name: 'スマホ', contextOptions: { viewport: { width: 390, height: 844 }, hasTouch: true } },
] as const;

/** axe の target（shadow DOM / iframe の中は入れ子の配列）を読める 1 本のセレクタ文字列にする */
function formatTarget(target: readonly (string | readonly string[])[]): string {
  return target.map((t) => (Array.isArray(t) ? t.join(' >>> ') : t)).join(' ');
}

async function runAxe(page: Page, exclude: readonly string[] = []) {
  const builder = new AxeBuilder({ page }).withTags(AXE_TAGS);
  for (const selector of exclude) builder.exclude(selector);
  const results = await builder.analyze();
  // incomplete（重なりや背景画像で axe が背景色を判定できない等）は合否に使わないが、
  // 確認できていない箇所が見えるようにレポートへ注記する
  if (results.incomplete.length > 0) {
    test.info().annotations.push({
      type: 'axe-incomplete',
      description: results.incomplete
        .map(
          (r) =>
            `${r.id} x${r.nodes.length}: ${r.nodes.map((n) => formatTarget(n.target)).join(', ')}`
        )
        .join(' / '),
    });
  }
  // 失敗時に原因が読めるよう、ルール ID・影響度・該当要素だけに絞って比べる
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.map((n) => formatTarget(n.target)),
  }));
}

for (const viewport of VIEWPORTS) {
  test.describe(`axe 自動 a11y 検査（${viewport.name}）`, () => {
    for (const p of STATIC_PAGES) {
      test(`${p.name}（${p.path}）に WCAG A/AA の違反がない`, async ({ browser }) => {
        await withProductionCsp(
          browser,
          p.path,
          async (page) => {
            expect(await runAxe(page)).toEqual([]);
          },
          { skipHydration: true, contextOptions: viewport.contextOptions }
        );
      });
    }

    for (const slug of TOOL_SLUGS) {
      test(`/tools/${slug} に WCAG A/AA の違反がない`, async ({ browser }) => {
        await withProductionCsp(
          browser,
          `/tools/${slug}`,
          async (page) => {
            expect(await runAxe(page, EXCLUDES[slug])).toEqual([]);
          },
          { contextOptions: viewport.contextOptions }
        );
      });
    }
  });
}

test.describe('axe 自動 a11y 検査の陽性対照', () => {
  test('ラベルのない入力欄を差し込むと label 違反として検出する', async ({ browser }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      await page.locator('main').evaluate((main) => {
        const input = document.createElement('input');
        input.type = 'text';
        input.id = 'axe-positive-control-input';
        main.prepend(input);
      });
      const violations = await runAxe(page);
      expect(violations.map((v) => v.id)).toContain('label');
      expect(violations.find((v) => v.id === 'label')?.targets).toContain(
        '#axe-positive-control-input'
      );
    });
  });

  test('コントラストの足りない文字を差し込むと color-contrast 違反として検出する', async ({
    browser,
  }) => {
    await withProductionCsp(browser, '/tools/base64', async (page) => {
      // 本番 CSP 下でも効く Constructable Stylesheet で、白背景に薄い灰色の文字を作る
      // （csp-constructable-stylesheet.spec.ts で CSP 違反にならないことを確認済み）
      await page.locator('main').evaluate((main) => {
        const p = document.createElement('p');
        p.id = 'axe-positive-control-text';
        p.textContent = 'コントラスト不足の文字';
        main.prepend(p);
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          '#axe-positive-control-text { color: #eeeeee !important; background: #ffffff !important; }'
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      });
      const violations = await runAxe(page);
      expect(violations.map((v) => v.id)).toContain('color-contrast');
      expect(violations.find((v) => v.id === 'color-contrast')?.targets).toContain(
        '#axe-positive-control-text'
      );
    });
  });
});
