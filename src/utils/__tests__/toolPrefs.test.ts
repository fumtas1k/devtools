import { describe, it, expect } from 'vitest';
import {
  canUseToolPrefs,
  clearRecent,
  FAVORITES_KEY,
  getFavorites,
  getRecent,
  isFavorite,
  isValidSlug,
  MAX_RECENT,
  parseSlugList,
  RECENT_KEY,
  recordRecent,
  setFavorite,
  type PrefsStorage,
} from '@/utils/toolPrefs';
import { tools } from '@/data/tools';

function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** Cookie・サイトデータをブロックしたブラウザのように、すべての操作で例外を投げる */
const blockedStorage: PrefsStorage = {
  getItem: () => {
    throw new DOMException('blocked', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('blocked', 'SecurityError');
  },
  removeItem: () => {
    throw new DOMException('blocked', 'SecurityError');
  },
};

describe('isValidSlug', () => {
  it('英小文字・数字・ハイフンの slug を受け付ける', () => {
    expect(isValidSlug('cert-decoder')).toBe(true);
    expect(isValidSlug('uuid-v7')).toBe(true);
  });

  it('すべてのツールの slug を受け付ける（受け付けないと、そのツールをお気に入りにできない）', () => {
    expect(tools.filter((tool) => !isValidSlug(tool.slug)).map((tool) => tool.slug)).toEqual([]);
  });

  it('セレクタや URL を壊しうる文字列・slug でない値を拒否する', () => {
    for (const value of ['', 'a"]', '../x', 'Cert', 'a--b', '-a', 'a b', 'a'.repeat(65), 1, null]) {
      expect(isValidSlug(value)).toBe(false);
    }
  });
});

describe('parseSlugList', () => {
  it('壊れた JSON・配列以外は空にする', () => {
    expect(parseSlugList(null, 5)).toEqual([]);
    expect(parseSlugList('{', 5)).toEqual([]);
    expect(parseSlugList('{"a":1}', 5)).toEqual([]);
  });

  it('slug でない要素と重複を捨て、先頭から max 件まで', () => {
    expect(parseSlugList('["a", 1, "a", "B", "b", "c", "d"]', 3)).toEqual(['a', 'b', 'c']);
  });
});

describe('お気に入り', () => {
  it('加えた順に並べ、外すと消える。slug だけを保存する', () => {
    const storage = memoryStorage();
    expect(setFavorite('jwt-decoder', true, storage)).toBe(true);
    expect(setFavorite('base64', true, storage)).toBe(true);
    expect(setFavorite('jwt-decoder', true, storage)).toBe(true);
    expect(getFavorites(storage)).toEqual(['base64', 'jwt-decoder']);
    expect(storage.data.get(FAVORITES_KEY)).toBe('["base64","jwt-decoder"]');
    expect(isFavorite('base64', storage)).toBe(true);

    expect(setFavorite('base64', false, storage)).toBe(true);
    expect(setFavorite('jwt-decoder', false, storage)).toBe(true);
    expect(getFavorites(storage)).toEqual([]);
    // 空になったらキーごと消す
    expect(storage.data.has(FAVORITES_KEY)).toBe(false);
  });

  it('slug でない値は保存しない', () => {
    const storage = memoryStorage();
    expect(setFavorite('<script>', true, storage)).toBe(false);
    expect(storage.data.size).toBe(0);
  });
});

describe('最近使ったツール', () => {
  it('開いた順に先頭へ置き、重複を除いて MAX_RECENT 件まで覚える', () => {
    const storage = memoryStorage();
    const slugs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    for (const slug of slugs) recordRecent(slug, storage);
    expect(getRecent(storage)).toEqual(['g', 'f', 'e', 'd', 'c', 'b']);
    expect(getRecent(storage)).toHaveLength(MAX_RECENT);

    recordRecent('d', storage);
    expect(getRecent(storage)).toEqual(['d', 'g', 'f', 'e', 'c', 'b']);
    expect(storage.data.get(RECENT_KEY)).toBe('["d","g","f","e","c","b"]');
  });

  it('履歴を消すとキーごと消え、お気に入りは残る', () => {
    const storage = memoryStorage();
    recordRecent('a', storage);
    setFavorite('b', true, storage);
    expect(clearRecent(storage)).toBe(true);
    expect(storage.data.has(RECENT_KEY)).toBe(false);
    expect(getFavorites(storage)).toEqual(['b']);
  });

  it('手で書き換えられた値でも、slug でない要素は読まない', () => {
    const storage = memoryStorage({ [RECENT_KEY]: '["a", "x\\"]", {"slug":"b"}, "c"]' });
    expect(getRecent(storage)).toEqual(['a', 'c']);
  });
});

describe('localStorage が使えないとき', () => {
  it('読み取りは空、書き込みは false で、例外を外に出さない', () => {
    expect(canUseToolPrefs(blockedStorage)).toBe(false);
    expect(canUseToolPrefs(null)).toBe(false);
    expect(getFavorites(blockedStorage)).toEqual([]);
    expect(getRecent(blockedStorage)).toEqual([]);
    expect(setFavorite('a', true, blockedStorage)).toBe(false);
    expect(recordRecent('a', blockedStorage)).toBe(false);
    expect(clearRecent(blockedStorage)).toBe(false);
  });

  it('読めても書けないときは使えないとみなす（押しても何も起きないボタンを出さない）', () => {
    const readOnly: PrefsStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError');
      },
      removeItem: () => {},
    };
    expect(canUseToolPrefs(readOnly)).toBe(false);
  });

  it('使えるときは canUseToolPrefs が true で、確かめたキーは残さない（陽性対照）', () => {
    const storage = memoryStorage();
    expect(canUseToolPrefs(storage)).toBe(true);
    expect(storage.data.size).toBe(0);
  });
});
