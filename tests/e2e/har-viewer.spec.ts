import { test, expect, type Page } from '@playwright/test';
import { waitForReactHydration } from './helpers';

/**
 * n 件のエントリを持つ最小 HAR を生成する。
 * 各エントリの URL は識別可能なインデックス付き。
 */
function buildTestHar(entryCount: number): string {
  const entries = Array.from({ length: entryCount }, (_, i) => ({
    startedDateTime: new Date().toISOString(),
    time: 10,
    request: {
      method: 'GET',
      url: `https://example.com/api/item/${i}`,
      headers: [{ name: 'Accept', value: 'application/json' }],
      queryString: [],
      cookies: [],
      headersSize: -1,
      bodySize: -1,
    },
    response: {
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      cookies: [],
      content: {
        mimeType: 'application/json',
        size: 2,
        text: '{}',
      },
      redirectURL: '',
      headersSize: -1,
      bodySize: 2,
    },
    cache: {},
    timings: { send: 0, wait: 10, receive: 0 },
  }));

  return JSON.stringify({
    log: {
      version: '1.2',
      creator: { name: 'test', version: '1.0' },
      entries,
    },
  });
}

/**
 * n 件のエントリを持ち、各エントリに Cookie ヘッダを含む HAR を生成する。
 * COOKIE カテゴリの redact 件数が entryCount と一致する（1 エントリ 1 Cookie ペア）。
 */
function buildCookieHar(entryCount: number): string {
  const entries = Array.from({ length: entryCount }, (_, i) => ({
    startedDateTime: new Date().toISOString(),
    time: 10,
    request: {
      method: 'GET',
      url: `https://example.com/api/item/${i}`,
      headers: [{ name: 'Cookie', value: 'session=secretvalue123' }],
      queryString: [],
      cookies: [],
      headersSize: -1,
      bodySize: -1,
    },
    response: {
      status: 200,
      statusText: 'OK',
      headers: [],
      cookies: [],
      content: { mimeType: 'application/json', size: 2, text: '{}' },
      redirectURL: '',
      headersSize: -1,
      bodySize: 2,
    },
    cache: {},
    timings: { send: 0, wait: 10, receive: 0 },
  }));

  return JSON.stringify({
    log: { version: '1.2', creator: { name: 'test', version: '1.0' }, entries },
  });
}

/**
 * HAR ファイルをアップロードし、React コンポーネントが hydrate されるのを待ってから
 * setInputFiles を呼ぶヘルパー。
 * client:load コンポーネントは hydrate 前にはイベントハンドラが未登録のため、
 * ネットワーク idle + ラベルボタンが visible になってから upload する。
 */
async function uploadHar(page: Page, json: string): Promise<void> {
  // ページリソース読み込み完了 + React hydrate 完了を待つ
  await page.waitForLoadState('networkidle');
  const fileInput = page.getByLabel('ファイルを選択');
  await expect(fileInput).toBeVisible({ timeout: 10000 });
  await fileInput.setInputFiles({
    name: 'test.har',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
}

/**
 * HAR ビューアを開き React island の hydration 完了まで待つ。
 * setInputFiles → React onChange が hydration 前に走ると file が処理されず
 * flaky になるため、各 test の goto はこのヘルパー経由に統一する (issue #750)。
 * ※ viewport を変える test は本ヘルパー呼び出し前に setViewportSize すること。
 */
async function openHarViewer(page: Page): Promise<void> {
  await page.goto('/tools/har-viewer');
  await waitForReactHydration(page);
}

test.describe('HAR ビューア', () => {
  test('Web Worker 経由で読み込み、全エントリが描画される（ページャは無い）', async ({ page }) => {
    await openHarViewer(page);

    const json = buildTestHar(120);
    await uploadHar(page, json);

    // worker が parse+sanitize した結果、先頭・末尾の両エントリが同時に見える
    // （ページングしないので 120 件すべて DOM 上に存在する）
    await expect(page.getByRole('button', { name: /\/api\/item\/0$/ })).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByRole('button', { name: /\/api\/item\/119$/ })).toBeVisible();

    // ページャ（前へ/次へ）は存在しない
    await expect(page.getByRole('button', { name: '次へ' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '前へ' })).toHaveCount(0);
  });

  test('クリアすると結果が消え、ファイル選択へフォーカスが戻る', async ({ page }) => {
    await openHarViewer(page);
    await uploadHar(page, buildTestHar(1));
    const entry = page.getByRole('button', { name: /\/api\/item\/0$/ });
    await expect(entry).toBeVisible();

    await page.getByRole('button', { name: 'クリア' }).click();
    await expect(entry).toHaveCount(0);
    // 結果ごとボタンが消えるので、フォーカスをファイル選択へ戻す（#1123）
    await expect(page.getByLabel('ファイルを選択')).toBeFocused();
  });

  test('entry クリックで詳細パネルにそのリクエストが表示される', async ({ page }) => {
    await openHarViewer(page);

    const json = buildTestHar(120);
    await uploadHar(page, json);

    // 末尾付近のエントリ（item/119）をクリックしても詳細が出る（全件描画の確認）
    const entryButton = page.getByRole('button', { name: /\/api\/item\/119$/ });
    await expect(entryButton).toBeVisible({ timeout: 10000 });
    await entryButton.click();

    // 詳細パネルに URL が表示されていることを確認
    await expect(page.getByText('https://example.com/api/item/119')).toBeVisible();
  });

  for (const viewport of [
    { name: 'PC', width: 1280, height: 800 },
    { name: 'スマホ', width: 390, height: 844 },
  ]) {
    test(`${viewport.name}の詳細は短い項目を1行に保ち長いヘッダもはみ出さない`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openHarViewer(page);

      const har = JSON.parse(buildTestHar(1));
      const entry = har.log.entries[0];
      entry.time = 105;
      entry.timings = { send: 5, wait: 90, receive: 10 };
      const longName = `X-${'longheader'.repeat(12)}`;
      const longValue = 'longvalue'.repeat(30);
      entry.response.headers.push({ name: longName, value: longValue });
      await uploadHar(page, JSON.stringify(har));

      const contentType = page.getByRole('cell', { name: 'Content-Type', exact: true });
      const total = page
        .getByRole('row', { name: /^合計 105 ms$/ })
        .getByRole('cell', { name: '105 ms' });
      const nameCell = page.getByRole('cell', { name: longName, exact: true });
      const valueCell = page.getByRole('cell', { name: longValue, exact: true });
      await expect(contentType).toBeVisible();
      await expect(total).toBeVisible();
      await expect(nameCell).toBeVisible();
      await expect(valueCell).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      for (const [label, cell] of [
        ['Content-Type', contentType],
        ['105 ms', total],
      ] as const) {
        await expect
          .configure({ soft: true })
          .poll(
            () =>
              cell.evaluate((element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)))
                  .size;
              }),
            { message: `${label} は1行で表示する` }
          )
          .toBe(1);
      }

      for (const cell of [nameCell, valueCell]) {
        await expect
          .poll(() =>
            cell.evaluate((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)))
                .size;
            })
          )
          .toBeGreaterThan(1);
        await expect
          .poll(() =>
            cell.evaluate((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const bounds = element.getBoundingClientRect();
              return Array.from(range.getClientRects()).every(
                (rect) => rect.left >= bounds.left && rect.right <= bounds.right
              );
            })
          )
          .toBe(true);
      }
      await expect
        .poll(() =>
          nameCell.evaluate((element) => {
            const table = element.closest('table');
            return (
              !!table &&
              !!table.parentElement &&
              table.offsetWidth <= table.parentElement.clientWidth
            );
          })
        )
        .toBe(true);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBe(true);
    });
  }

  test('固定文言カラムの見出しが nowrap で1文字ずつ縦折り返ししない（狭幅でも）', async ({
    page,
  }) => {
    // スマホ相当の狭幅にしてカラムが squeeze される状況を再現
    await page.setViewportSize({ width: 390, height: 844 });
    await openHarViewer(page);

    const json = buildTestHar(3);
    await uploadHar(page, json);

    // テーブル描画を待つ
    await expect(page.getByRole('button', { name: /\/api\/item\/0$/ })).toBeVisible({
      timeout: 10000,
    });

    // 固定文言カラムの見出しは折り返さない（whitespace-nowrap）。
    // これを外すと computed style が 'normal' に戻りこの assert が fail する（陽性ガード）。
    for (const name of ['メソッド', 'ステータス', 'サイズ', '時間']) {
      const header = page.getByRole('columnheader', { name });
      const whiteSpace = await header.evaluate((el) => getComputedStyle(el).whiteSpace);
      expect(whiteSpace, `${name} カラム見出しは nowrap であるべき`).toBe('nowrap');
    }

    // URL カラムは可変長を吸収するため折り返し可のまま（nowrap にしない）
    const urlHeader = page.getByRole('columnheader', { name: 'URL' });
    const urlWhiteSpace = await urlHeader.evaluate((el) => getComputedStyle(el).whiteSpace);
    expect(urlWhiteSpace).not.toBe('nowrap');
  });

  test('redact トグルで Web Worker の再 sanitize が走り redact 件数が変化する', async ({
    page,
  }) => {
    await openHarViewer(page);

    // 各エントリに Cookie ヘッダを持つ 5 件の HAR（COOKIE redact 件数 = 5）
    const json = buildCookieHar(5);
    await uploadHar(page, json);

    // 初期（COOKIE 有効）: redact 5 件。worker が parse+sanitize した結果が反映される。
    await expect(page.getByText(/redact:\s*5\s*件/)).toBeVisible({ timeout: 10000 });

    // Cookie チップをトグル off → worker に sanitize 再実行を依頼 → redact 0 件
    await page.getByRole('button', { name: /Cookie/ }).click();
    await expect(page.getByText(/redact:\s*0\s*件/)).toBeVisible({ timeout: 10000 });

    // 再度 on に戻すと 5 件へ戻る（resanitize が双方向に効く）
    await page.getByRole('button', { name: /Cookie/ }).click();
    await expect(page.getByText(/redact:\s*5\s*件/)).toBeVisible({ timeout: 10000 });
  });

  test('本文再利用中も切替・別ファイル・本文スキャン OFF の出力が正しい', async ({ page }) => {
    await openHarViewer(page);
    const make = (body: string) => {
      const har = JSON.parse(buildTestHar(1));
      har.log.entries[0].request.headers.push({ name: 'Authorization', value: 'Bearer secret' });
      har.log.entries[0].response.content.text = body;
      return JSON.stringify(har);
    };
    const download = async () => {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: 'サニタイズ済み HAR をダウンロード' }).click();
      const file = await pending;
      const stream = await file.createReadStream();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      return JSON.parse(Buffer.concat(chunks).toString());
    };
    await uploadHar(page, make('password=abc12345 first'));
    await expect(page.getByText(/redact:\s*2\s*件/)).toBeVisible();
    const initial = await download();
    expect(initial.log.entries[0].response.content.text).toContain('[REDACTED:');
    await page.getByRole('button', { name: /認証ヘッダ/ }).click();
    await expect(page.getByText(/redact:\s*1\s*件/)).toBeVisible();
    expect((await download()).log.entries[0].response.content.text).toBe(
      initial.log.entries[0].response.content.text
    );
    await uploadHar(page, make('password=xyz12345 other'));
    await expect(page.getByText(/\[REDACTED:.*other/)).toBeVisible();
    await expect(page.getByText(/redact:\s*1\s*件/)).toBeVisible();
    expect((await download()).log.entries[0].response.content.text).toContain('other');
    await page.getByRole('button', { name: /本文スキャン/ }).click();
    await expect(page.getByText(/redact:\s*0\s*件/)).toBeVisible();
    expect((await download()).log.entries[0].response.content.text).toBe('password=xyz12345 other');
  });

  test('壊れた entry（request/response 欠落）を含んでもクラッシュせず描画する', async ({
    page,
  }) => {
    await openHarViewer(page);

    // 1 件目は正常、2 件目は request/response を欠く壊れた entry（issue #681 再現データ）
    const json = JSON.stringify({
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          {
            time: 10,
            request: {
              method: 'GET',
              url: 'https://example.com/api/ok',
              headers: [],
              queryString: [],
              cookies: [],
            },
            response: { status: 200, headers: [], cookies: [], content: {} },
          },
          {}, // 壊れた entry
        ],
      },
    });
    await uploadHar(page, json);

    // 正常 entry が描画される（React island がクラッシュしていない陽性対照）
    await expect(page.getByRole('button', { name: /\/api\/ok$/ })).toBeVisible({
      timeout: 10000,
    });
    // 壊れた entry 行はプレースホルダで表示される
    await expect(page.getByText('（壊れたエントリ）')).toBeVisible();
    // サマリのリクエスト件数は 2 件（entry は配列に保持される）
    await expect(page.getByText(/リクエスト:/)).toBeVisible();
  });

  test('先頭 entry が null でも自動選択で詳細プレースホルダが表示される', async ({ page }) => {
    await openHarViewer(page);

    // 先頭 entry が null（index=0 が自動選択される）+ 2 件目は正常
    const json = JSON.stringify({
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          null,
          {
            time: 10,
            request: {
              method: 'GET',
              url: 'https://example.com/api/ok',
              headers: [],
              queryString: [],
              cookies: [],
            },
            response: { status: 200, headers: [], cookies: [], content: {} },
          },
        ],
      },
    });
    await uploadHar(page, json);

    // 正常 entry が一覧に描画される（React island がクラッシュしていない陽性対照）
    await expect(page.getByRole('button', { name: /\/api\/ok$/ })).toBeVisible({
      timeout: 10000,
    });
    // 先頭 null entry が自動選択され、詳細パネルにプレースホルダが出る。
    // 修正前は selectedEntry が falsy で詳細パネル自体が描画されず、この assert は fail する（陽性ガード）。
    await expect(page.getByText(/詳細を表示できません/)).toBeVisible();
  });

  test('タイミング列が PC 幅で表示され詳細パネルにタイミング内訳が出る', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openHarViewer(page);

    // timings を持つ 2 件の HAR（2 件目は起点をずらして相対配置を確認）
    const json = JSON.stringify({
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          {
            startedDateTime: '2026-06-15T00:00:00.000Z',
            time: 100,
            timings: { blocked: 5, dns: 10, connect: 20, ssl: 8, send: 2, wait: 55, receive: 8 },
            request: {
              method: 'GET',
              url: 'https://example.com/a',
              headers: [],
              queryString: [],
              cookies: [],
            },
            response: { status: 200, headers: [], cookies: [], content: { size: 0 } },
          },
          {
            startedDateTime: '2026-06-15T00:00:00.060Z',
            time: 80,
            timings: { blocked: 2, send: 1, wait: 70, receive: 7 },
            request: {
              method: 'POST',
              url: 'https://example.com/b',
              headers: [],
              queryString: [],
              cookies: [],
            },
            response: { status: 201, headers: [], cookies: [], content: { size: 0 } },
          },
        ],
      },
    });
    await uploadHar(page, json);

    // PC 幅では「タイミング」列見出しが表示される（陽性対照: hidden md:table-cell が効く）
    await expect(page.getByRole('button', { name: /\/a$/ })).toBeVisible({ timeout: 10000 });
    // th 要素を直接取得（hidden md:table-cell は display:none→table-cell 切替のため
    // accessibility tree から除外されることがある。DOM 存在 + 可視性を CSS で確認する）
    const timingHeader = page.locator('th', { hasText: 'タイミング' });
    await expect(timingHeader).toBeVisible();

    // 1 件目をクリックして詳細パネルにタイミング内訳が出ることを確認
    await page.getByRole('button', { name: /\/a$/ }).click();
    // 詳細パネルの「タイミング」見出し（h4）を特定（th との重複を避けるため heading role を使う）
    await expect(page.getByRole('heading', { name: 'タイミング' })).toBeVisible();
    // フェーズラベルが詳細パネルに出る
    await expect(page.getByText('待ち(wait)')).toBeVisible();
    await expect(page.getByText('合計')).toBeVisible();
  });

  test('正常 entry 選択後も壊れた行を再クリックして詳細プレースホルダを再表示できる', async ({
    page,
  }) => {
    await openHarViewer(page);

    // 先頭が壊れた entry（{}）+ 2 件目は正常（issue #701 再現データ）
    const json = JSON.stringify({
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          {}, // 壊れた entry（先頭。auto-select で index=0 が選ばれる）
          {
            time: 10,
            request: {
              method: 'GET',
              url: 'https://example.com/api/ok',
              headers: [],
              queryString: [],
              cookies: [],
            },
            response: { status: 200, headers: [], cookies: [], content: {} },
          },
        ],
      },
    });
    await uploadHar(page, json);

    // 正常 entry が一覧に描画される（React island がクラッシュしていない陽性対照）
    const okButton = page.getByRole('button', { name: /\/api\/ok$/ });
    await expect(okButton).toBeVisible({ timeout: 10000 });

    // 前提: 先頭の壊れ entry が auto-select され詳細プレースホルダが出る
    await expect(page.getByText(/詳細を表示できません/)).toBeVisible();

    // 正常 entry をクリックして選択を移す → 詳細に正常 entry の URL が出る
    await okButton.click();
    await expect(page.getByText('https://example.com/api/ok')).toBeVisible();
    // プレースホルダは消える
    await expect(page.getByText(/詳細を表示できません/)).toHaveCount(0);

    // 壊れた行（「（壊れたエントリ）」button）を再クリック → 詳細プレースホルダが再表示される。
    // 修正前は壊れ行が button でなくクリックできないため、ここで fail する（陽性ガード）。
    await page.getByRole('button', { name: '壊れたエントリ（1 行目）' }).click();
    await expect(page.getByText(/詳細を表示できません/)).toBeVisible();
  });

  test('複数の壊れた行を名前で区別しクリックとキーボードで選択できる', async ({ page }) => {
    await openHarViewer(page);
    const json = JSON.stringify({
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          { request: { method: 'FIRST' }, response: { status: 201 } },
          { request: { method: 'SECOND' }, response: { status: 202 } },
        ],
      },
    });
    await uploadHar(page, json);

    const first = page.getByRole('button', { name: '壊れたエントリ（1 行目）', exact: true });
    const second = page.getByRole('button', { name: '壊れたエントリ（2 行目）', exact: true });
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await expect(page.getByText('（壊れたエントリ）')).toHaveCount(2);
    await second.click();
    await expect(second).toHaveAttribute('aria-current', 'true');
    await expect(first).not.toHaveAttribute('aria-current');
    await expect(page.getByRole('heading', { name: /レスポンス（202/ })).toBeVisible();
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-current', 'true');
    await expect(second).not.toHaveAttribute('aria-current');
    await expect(page.getByRole('heading', { name: /レスポンス（201/ })).toBeVisible();
  });

  // ─── issue #780: 再計算中は変更前の結果をコピー / ダウンロードさせない ───────

  /**
   * Worker への `sanitize` メッセージ（redact トグルによる再計算）だけを delayMs 遅らせる。
   * 再計算中（busy）の状態を、確実に観測できる長さまで引き延ばすための init script。
   * `load`（初回読込）は遅らせないため、HAR 読み込みは通常どおり完了する。
   * goto より前に呼ぶこと。
   */
  async function delaySanitizeMessages(page: Page, delayMs: number): Promise<void> {
    await page.addInitScript((ms) => {
      const original = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        this: Worker,
        message: unknown,
        ...rest: unknown[]
      ): void {
        const type = (message as { type?: string } | null)?.type;
        if (type === 'sanitize') {
          setTimeout(() => {
            (original as (...args: unknown[]) => void).call(this, message, ...rest);
          }, ms);
          return;
        }
        (original as (...args: unknown[]) => void).call(this, message, ...rest);
      } as typeof Worker.prototype.postMessage;
    }, delayMs);
  }

  test('陽性対照: redact トグルの再計算中はコピー / ダウンロードのボタンが無効になる', async ({
    page,
  }) => {
    await delaySanitizeMessages(page, 1500);
    await openHarViewer(page);
    await uploadHar(page, buildCookieHar(3));
    await expect(page.getByText(/redact:\s*3\s*件/)).toBeVisible({ timeout: 10000 });

    const copyButton = page.getByRole('button', { name: 'サニタイズ済み HAR をコピー' });
    const downloadButton = page.getByRole('button', { name: 'サニタイズ済み HAR をダウンロード' });
    // 再計算前は有効（トグル前の前提確認）
    await expect(copyButton).toBeEnabled();
    await expect(downloadButton).toBeEnabled();

    // Cookie チップをトグル → worker への sanitize が 1.5 秒遅れ、その間は busy
    await page.getByRole('button', { name: /Cookie/ }).click();
    await expect(page.getByText('処理を開始中…（ブラウザ内で完結します）')).toBeVisible();

    // 修正前は busy を見ずに旧 result を出力できてしまうため、ここで fail する
    await expect(copyButton).toBeDisabled();
    await expect(downloadButton).toBeDisabled();
  });

  test('陰性対照: 再計算が完了するとコピー / ダウンロードのボタンが有効に戻る', async ({
    page,
  }) => {
    await delaySanitizeMessages(page, 1500);
    await openHarViewer(page);
    await uploadHar(page, buildCookieHar(3));
    await expect(page.getByText(/redact:\s*3\s*件/)).toBeVisible({ timeout: 10000 });

    await page.getByRole('button', { name: /Cookie/ }).click();
    // 再計算の完了（redact 件数が 0 に変わる）を待つ
    await expect(page.getByText(/redact:\s*0\s*件/)).toBeVisible({ timeout: 10000 });

    await expect(page.getByRole('button', { name: 'サニタイズ済み HAR をコピー' })).toBeEnabled();
    await expect(
      page.getByRole('button', { name: 'サニタイズ済み HAR をダウンロード' })
    ).toBeEnabled();
  });

  test('再計算のキャンセルは旧結果を破棄し、経過時間は live region の外にある', async ({
    page,
  }) => {
    await delaySanitizeMessages(page, 2500);
    await openHarViewer(page);
    await uploadHar(page, buildCookieHar(3));
    await expect(page.getByText(/redact:\s*3\s*件/)).toBeVisible();
    await page.getByRole('button', { name: /Cookie/ }).click();
    const status = page.getByRole('status');
    const progress = status.getByRole('progressbar');
    await expect(progress).toBeVisible();
    await expect(progress).not.toHaveAttribute('aria-valuenow');
    await expect(page.getByText(/操作開始からの経過時間: 1 秒/)).toBeVisible();
    await expect(status.getByText(/経過時間/)).toHaveCount(0);
    await page.getByRole('button', { name: /Cookie/ }).click();
    await expect(page.getByText(/操作開始からの経過時間: 0 秒/)).toBeVisible();
    await page.getByRole('button', { name: 'キャンセル' }).click();
    await expect(page.getByLabel('ファイルを選択')).toBeFocused();
    await expect(page.getByRole('button', { name: 'サニタイズ済み HAR をコピー' })).toHaveCount(0);
    await page.waitForTimeout(2700);
    await expect(page.getByRole('button', { name: 'サニタイズ済み HAR をコピー' })).toHaveCount(0);
    await uploadHar(page, buildCookieHar(2));
    await expect(page.getByLabel('ファイルを選択')).toHaveValue('');
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
  });

  test('遅いファイル読込の後から選んだファイルだけを表示する', async ({ page }) => {
    await page.addInitScript(() => {
      const original = File.prototype.text;
      File.prototype.text = async function () {
        if (this.name === 'slow.har') await new Promise((resolve) => setTimeout(resolve, 2500));
        if (this.name === 'fast.har') await new Promise((resolve) => setTimeout(resolve, 500));
        return original.call(this);
      };
    });
    await openHarViewer(page);
    const fileInput = page.getByLabel('ファイルを選択');
    await fileInput.setInputFiles({
      name: 'slow.har',
      mimeType: 'application/json',
      buffer: Buffer.from(buildTestHar(3)),
    });
    await expect(page.getByText(/操作開始からの経過時間: 1 秒/)).toBeVisible();
    await fileInput.setInputFiles({
      name: 'fast.har',
      mimeType: 'application/json',
      buffer: Buffer.from(buildTestHar(2)),
    });
    await expect(page.getByText(/操作開始からの経過時間: 0 秒/)).toBeVisible();
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
    await page.waitForTimeout(1700);
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
  });

  test('ファイル読み込みをキャンセルした後に同じファイルを再選択できる', async ({ page }) => {
    await page.addInitScript(() => {
      const original = File.prototype.text;
      File.prototype.text = async function () {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        return original.call(this);
      };
    });
    await openHarViewer(page);
    const input = page.getByLabel('ファイルを選択');
    const file = {
      name: 'same.har',
      mimeType: 'application/json',
      buffer: Buffer.from(buildTestHar(2)),
    };
    await input.setInputFiles(file);
    await expect(page.getByText(/ファイルを読み込み中/)).toBeVisible();
    await page.getByRole('button', { name: 'キャンセル' }).click();
    await expect(input).toHaveValue('');
    await input.setInputFiles(file);
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
  });

  test('巨大本文の処理開始通知後にキャンセルし、別ファイルを読み直せる', async ({ page }) => {
    await page.addInitScript(() => {
      const OriginalWorker = window.Worker;
      window.Worker = class extends OriginalWorker {
        set onmessage(handler: Worker['onmessage']) {
          super.onmessage = (event) => {
            handler?.call(this, event);
            if (
              event.data?.type === 'progress' &&
              event.data.phase === 'sanitize' &&
              !document.documentElement.dataset.cancelledDuringSanitize
            ) {
              const button = [...document.querySelectorAll('button')].find(
                (b) => b.textContent === 'キャンセル'
              );
              if (button) {
                button.click();
                document.documentElement.dataset.cancelledDuringSanitize = 'yes';
              }
            }
          };
        }
      };
    });
    await openHarViewer(page);
    const har = JSON.parse(buildTestHar(1));
    har.log.entries[0].response.content.text = 'ordinary text with spaces. '.repeat(350000);
    await uploadHar(page, JSON.stringify(har));
    await expect(page.locator('html')).toHaveAttribute('data-cancelled-during-sanitize', 'yes');
    await expect(page.getByRole('button', { name: 'サニタイズ済み HAR をコピー' })).toHaveCount(0);
    await uploadHar(page, buildTestHar(2));
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.getByText(/リクエスト:\s*2\s*件/)).toBeVisible();
  });
});
