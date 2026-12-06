import { describe, it, expect } from 'vitest';
import { PAGES } from '../e2e/visual-regression-pages';
import {
  HYDRATION_CHUNK_MAX_PAGES,
  HYDRATION_PAGE_CHUNKS,
  chunkPages,
} from '../e2e/hydration-page-chunks';

/**
 * meta test: hydration 巡回 spec のチャンク分割が PAGES を漏れなく覆うことを検証する (#1032)
 *
 * `hydration-check.spec.ts` / `hydration-check-dev.spec.ts` はチャンクごとに 1 test を
 * 立てるため、分割ロジックがページを落とす・重複させると検知範囲が黙って欠ける。
 * 陽性対照として、壊れたチャンクを `isExactCover` が確かに検知することも確かめる
 * (test-gates skill)。
 */

/** chunks を順に連結すると pages と完全一致し、各チャンクが 1〜max 件であれば true */
function isExactCover(
  chunks: readonly (readonly string[])[],
  pages: readonly string[],
  max: number
) {
  if (chunks.some((chunk) => chunk.length < 1 || chunk.length > max)) return false;
  const flat = chunks.flat();
  return flat.length === pages.length && flat.every((path, i) => path === pages[i]);
}

/** 各チャンクの件数差が 1 以内なら true (空配列は true) */
function isEven(chunks: readonly (readonly string[])[]) {
  if (chunks.length === 0) return true;
  const sizes = chunks.map((chunk) => chunk.length);
  return Math.max(...sizes) - Math.min(...sizes) <= 1;
}

describe('HYDRATION_PAGE_CHUNKS', () => {
  it('PAGES を順序どおり・重複なしで覆い、各チャンクが上限以下', () => {
    expect(isExactCover(HYDRATION_PAGE_CHUNKS, PAGES, HYDRATION_CHUNK_MAX_PAGES)).toBe(true);
  });

  it('チャンクの件数差は 1 以内 (極端に重いチャンクを作らない)', () => {
    expect(isEven(HYDRATION_PAGE_CHUNKS)).toBe(true);
  });
});

describe('chunkPages', () => {
  it.each([
    [0, 6],
    [1, 6],
    [6, 6],
    [7, 6],
    [43, 6],
    [44, 6],
    [5, 1],
  ])('%i 件を上限 %i で分割しても完全に覆い、件数差は 1 以内', (count, max) => {
    const pages = Array.from({ length: count }, (_, i) => `/p${i}`);
    const chunks = chunkPages(pages, max);
    expect(chunks).toHaveLength(Math.ceil(count / max));
    expect(isExactCover(chunks, pages, max)).toBe(true);
    expect(isEven(chunks)).toBe(true);
  });

  it('端数は先頭のチャンクから 1 件ずつ配る (末尾に小さいチャンクを残さない)', () => {
    const pages = Array.from({ length: 43 }, (_, i) => `/p${i}`);
    expect(chunkPages(pages, 6).map((chunk) => chunk.length)).toEqual([6, 6, 6, 5, 5, 5, 5, 5]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('上限 %s は RangeError', (max) => {
    expect(() => chunkPages(['/'], max)).toThrow(RangeError);
  });
});

describe('isExactCover の陽性対照', () => {
  const pages = ['/a', '/b', '/c', '/d'];
  it.each([
    ['ページ欠落', [['/a', '/b'], ['/c']]],
    [
      'ページ重複',
      [
        ['/a', '/b'],
        ['/b', '/c', '/d'],
      ],
    ],
    [
      '順序入れ替え',
      [
        ['/b', '/a'],
        ['/c', '/d'],
      ],
    ],
    ['上限超過', [['/a', '/b', '/c'], ['/d']]],
    ['空チャンク', [['/a', '/b'], [], ['/c', '/d']]],
  ])('%s を検知する', (_label, chunks) => {
    expect(isExactCover(chunks, pages, 2)).toBe(false);
  });
});

describe('isEven の陽性対照', () => {
  it('端数を末尾に寄せた分割 ([6, 1]) を検知する', () => {
    const naive = [['/a', '/b', '/c', '/d', '/e', '/f'], ['/g']];
    expect(isEven(naive)).toBe(false);
  });
});
