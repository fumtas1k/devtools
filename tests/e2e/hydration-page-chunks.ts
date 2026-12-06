import { PAGES } from './visual-regression-pages';

/**
 * hydration 巡回（production / dev）を分割するときの 1 テストあたりの最大ページ数。
 *
 * 全 PAGES を 1 テストで直列に巡回すると、ツール追加のたびに所要時間が伸び、CI の負荷が
 * 高い時間帯に既定の 30 秒 timeout を超えて落ちる（#1032）。チャンク単位のテストに分けて
 * `fullyParallel` の worker に分散し、1 テストを数秒に収める。timeout 自体は伸ばさない。
 *
 * 1 ページは CI で 0.5〜0.8 秒程度（#1032 の診断ログ）。6 ページなら 1 テスト 5 秒前後で、
 * 負荷で数倍に伸びても 30 秒に収まる。
 */
export const HYDRATION_CHUNK_MAX_PAGES = 6;

/**
 * `pages` を順序を保ったまま、各チャンクが `maxSize` 件以下になるよう均等に分ける。
 * 端数を最後のチャンクに寄せず、チャンク間の件数差を 1 以内にする。
 */
export function chunkPages<T>(pages: readonly T[], maxSize: number): T[][] {
  if (!Number.isInteger(maxSize) || maxSize < 1) {
    throw new RangeError(`maxSize must be a positive integer: ${maxSize}`);
  }
  const count = Math.ceil(pages.length / maxSize);
  const chunks: T[][] = [];
  let start = 0;
  for (let i = 0; i < count; i++) {
    const size = Math.floor(pages.length / count) + (i < pages.length % count ? 1 : 0);
    chunks.push(pages.slice(start, start + size));
    start += size;
  }
  return chunks;
}

export const HYDRATION_PAGE_CHUNKS = chunkPages(PAGES, HYDRATION_CHUNK_MAX_PAGES);
