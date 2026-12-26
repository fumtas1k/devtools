/**
 * お気に入り・最近使ったツール（Issue #1090、docs/decisions.md [211]）。
 *
 * ブラウザの localStorage に、ツールの slug（`/tools/<slug>` の部分）だけを JSON 配列で保存する。
 * 入力データ・時刻・回数は保存しない。保存した値は外部へ送らない。
 * localStorage が使えない環境（設定でブロック・容量超過など）では、読み取りは空、書き込みは
 * false を返して何もしない。
 */

export const FAVORITES_KEY = 'devtools:favorite-tools';
export const RECENT_KEY = 'devtools:recent-tools';
/** 最近使ったツールとして覚えておく件数 */
export const MAX_RECENT = 6;
/** お気に入りの上限（ツール数より十分大きい値。壊れた値で配列が膨らむのを防ぐ） */
export const MAX_FAVORITES = 100;
/** 同じページ内の表示（ボタン・サイドバー・トップページ）へ変更を知らせるイベント名 */
export const TOOL_PREFS_CHANGE_EVENT = 'devtools:tool-prefs-change';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 64;

export type PrefsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** slug として受け付ける文字列か（英小文字・数字・ハイフンだけ）。セレクタに埋め込む前の検査も兼ねる */
export function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

/** 保存値を slug の配列として読む。壊れた値・slug でない要素・重複は捨て、先頭から max 件まで */
export function parseSlugList(raw: string | null, max: number): string[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const slugs: string[] = [];
  for (const value of parsed) {
    if (slugs.length >= max) break;
    if (isValidSlug(value) && !slugs.includes(value)) slugs.push(value);
  }
  return slugs;
}

function browserStorage(): PrefsStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Cookie・サイトデータをブロックしていると localStorage の参照自体が SecurityError になる
    return null;
  }
}

const PROBE_KEY = 'devtools:storage-probe';

/**
 * localStorage を読み書きできるか。できないときはお気に入りボタンを出さない
 * （読めても書けない環境で、押しても何も起きないボタンを出さないため）。
 * 確かめるために一時的なキーを書いてすぐ消す。
 */
export function canUseToolPrefs(storage: PrefsStorage | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.getItem(FAVORITES_KEY);
    storage.setItem(PROBE_KEY, '1');
    storage.removeItem(PROBE_KEY);
    return true;
  } catch {
    return false;
  }
}

function readList(key: string, max: number, storage: PrefsStorage | null): string[] {
  if (!storage) return [];
  try {
    return parseSlugList(storage.getItem(key), max);
  } catch {
    return [];
  }
}

function writeList(key: string, slugs: readonly string[], storage: PrefsStorage | null): boolean {
  if (!storage) return false;
  try {
    if (slugs.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(slugs));
  } catch {
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TOOL_PREFS_CHANGE_EVENT));
  return true;
}

export function getFavorites(storage: PrefsStorage | null = browserStorage()): string[] {
  return readList(FAVORITES_KEY, MAX_FAVORITES, storage);
}

export function isFavorite(slug: string, storage: PrefsStorage | null = browserStorage()): boolean {
  return getFavorites(storage).includes(slug);
}

/** お気に入りに加える（末尾に追加）・外す。保存できたら true */
export function setFavorite(
  slug: string,
  favorite: boolean,
  storage: PrefsStorage | null = browserStorage()
): boolean {
  if (!isValidSlug(slug)) return false;
  const rest = getFavorites(storage).filter((s) => s !== slug);
  const next = favorite ? [...rest, slug].slice(-MAX_FAVORITES) : rest;
  return writeList(FAVORITES_KEY, next, storage);
}

export function getRecent(storage: PrefsStorage | null = browserStorage()): string[] {
  return readList(RECENT_KEY, MAX_RECENT, storage);
}

/** 開いたツールを最近使ったツールの先頭に置く（重複は除き、MAX_RECENT 件まで） */
export function recordRecent(
  slug: string,
  storage: PrefsStorage | null = browserStorage()
): boolean {
  if (!isValidSlug(slug)) return false;
  const current = getRecent(storage);
  if (current[0] === slug) return true;
  const next = [slug, ...current.filter((s) => s !== slug)].slice(0, MAX_RECENT);
  return writeList(RECENT_KEY, next, storage);
}

export function clearRecent(storage: PrefsStorage | null = browserStorage()): boolean {
  return writeList(RECENT_KEY, [], storage);
}
