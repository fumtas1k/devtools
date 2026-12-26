import { describe, it, expect } from 'vitest';
import { decodeTime, ulid } from 'ulidx';
import { v1, v4, v6, v7 } from 'uuid';
import { inspectUlid, inspectUuid } from '@/utils/id-inspect';

describe('inspectUlid', () => {
  it('空文字・空白だけなら null を返す', () => {
    expect(inspectUlid('')).toBeNull();
    expect(inspectUlid('   ')).toBeNull();
  });

  it('タイムスタンプ部を ulidx の decodeTime と同じ値に読む', () => {
    const r = inspectUlid('01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(r).toMatchObject({
      ok: true,
      normalized: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      timePart: '01ARZ3NDEK',
      randomPart: 'TSV4RRFFQ69G5FAV',
      unixMs: 1469922850259,
      iso: '2016-07-30T23:54:10.259Z',
    });
  });

  it('生成した ULID の時刻を正しく読む（往復）', () => {
    for (let i = 0; i < 20; i++) {
      const id = ulid();
      const r = inspectUlid(id);
      expect(r).toMatchObject({ ok: true, unixMs: decodeTime(id) });
    }
  });

  it('小文字・前後の空白を受け付け、大文字に正規化する', () => {
    const r = inspectUlid('  01arz3ndektsv4rrffq69g5fav\n');
    expect(r).toMatchObject({ ok: true, normalized: '01ARZ3NDEKTSV4RRFFQ69G5FAV' });
  });

  it('最大値 7ZZZ… は 2^48 - 1 ミリ秒として読む', () => {
    expect(inspectUlid('7ZZZZZZZZZZZZZZZZZZZZZZZZZ')).toMatchObject({
      ok: true,
      unixMs: 2 ** 48 - 1,
    });
  });

  it('先頭が 8 以上なら最大値超過のエラー', () => {
    expect(inspectUlid('8ZZZZZZZZZZZZZZZZZZZZZZZZZ')).toEqual({
      ok: false,
      error: 'ULID の最大値（7ZZZZZZZZZZZZZZZZZZZZZZZZZ）を超えています',
      detail: '先頭の文字は 0〜7 です（入力は 8）',
    });
  });

  it('文字数が違えば固定文言のエラーと、入力の文字数を補足に返す', () => {
    const r = inspectUlid('01ARZ3NDEK');
    expect(r).toEqual({ ok: false, error: 'ULID は 26 文字です', detail: '入力は 10 文字です' });
  });

  it('Crockford Base32 に無い文字は重複を除いて列挙する', () => {
    expect(inspectUlid('01ARZ3NDEKTSV4RRFFQ69G5FUU')).toEqual({
      ok: false,
      error: 'ULID に使えない文字が含まれています（Crockford Base32 では I・L・O・U を使いません）',
      detail: '使えない文字: U',
    });
  });

  it('UUID を貼ったら UUID 生成ツールへ案内する', () => {
    const r = inspectUlid('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
    expect(r).toEqual({ ok: false, error: 'UUID の形式です。UUID 生成ツールで解析できます' });
  });
});

describe('inspectUuid', () => {
  it('空文字・空白だけなら null を返す', () => {
    expect(inspectUuid('')).toBeNull();
    expect(inspectUuid(' \t')).toBeNull();
  });

  // RFC 9562 Appendix A のテストベクタ（いずれも 2022-02-22 14:22:22 -05:00）
  it('v1 のタイムスタンプ・clock_seq・node を読む（RFC 9562 A.1）', () => {
    const r = inspectUuid('C232AB00-9414-11EC-B3C8-9F6BDECED846');
    expect(r).toEqual({
      ok: true,
      normalized: 'c232ab00-9414-11ec-b3c8-9f6bdeced846',
      special: null,
      variant: 'rfc9562',
      version: 1,
      timestamp: { unixMs: Date.UTC(2022, 1, 22, 19, 22, 22), iso: '2022-02-22T19:22:22.000Z' },
      clockSeq: 0x33c8,
      node: '9f:6b:de:ce:d8:46',
    });
  });

  it('v6 のタイムスタンプを読む（RFC 9562 A.5）', () => {
    const r = inspectUuid('1EC9414C-232A-6B00-B3C8-9F6BDECED846');
    expect(r).toMatchObject({
      ok: true,
      version: 6,
      timestamp: { iso: '2022-02-22T19:22:22.000Z' },
      clockSeq: 0x33c8,
      node: '9f:6b:de:ce:d8:46',
    });
  });

  it('v7 のタイムスタンプを読む（RFC 9562 A.6）', () => {
    const r = inspectUuid('017F22E2-79B0-7CC3-98C4-DC0C0C07398F');
    expect(r).toMatchObject({
      ok: true,
      version: 7,
      variant: 'rfc9562',
      timestamp: { unixMs: 0x017f22e279b0, iso: '2022-02-22T19:22:22.000Z' },
      clockSeq: null,
      node: null,
    });
  });

  it('uuid パッケージで生成した v1 / v6 / v7 の時刻を、生成時の指定時刻として読む', () => {
    const msecs = Date.UTC(2026, 11, 26, 9, 30, 15, 123);
    for (const id of [v1({ msecs }), v6({ msecs }), v7({ msecs })]) {
      expect(inspectUuid(id)).toMatchObject({ ok: true, timestamp: { unixMs: msecs } });
    }
  });

  it('v4 はバージョンを読み、タイムスタンプは持たない', () => {
    expect(inspectUuid(v4())).toMatchObject({ ok: true, version: 4, timestamp: null });
  });

  it('1970 年より前の v1 も読む', () => {
    // 1582-10-15T00:00:00Z（グレゴリオ暦の起点 = タイムスタンプ 0）
    const r = inspectUuid('00000000-0000-1000-8000-000000000000');
    expect(r).toMatchObject({ ok: true, timestamp: { iso: '1582-10-15T00:00:00.000Z' } });
  });

  it('ハイフンなし・{}・urn:uuid: を受け付けて正規化する', () => {
    for (const raw of [
      '017f22e279b07cc398c4dc0c0c07398f',
      '{017f22e2-79b0-7cc3-98c4-dc0c0c07398f}',
      'urn:uuid:017f22e2-79b0-7cc3-98c4-dc0c0c07398f',
    ]) {
      expect(inspectUuid(raw)).toMatchObject({
        ok: true,
        normalized: '017f22e2-79b0-7cc3-98c4-dc0c0c07398f',
      });
    }
  });

  it('Nil / Max UUID はバージョンを持たない', () => {
    expect(inspectUuid('00000000-0000-0000-0000-000000000000')).toMatchObject({
      ok: true,
      special: 'nil',
      version: null,
    });
    expect(inspectUuid('ffffffff-ffff-ffff-ffff-ffffffffffff')).toMatchObject({
      ok: true,
      special: 'max',
      version: null,
    });
  });

  it.each([
    ['0', 'ncs'],
    ['8', 'rfc9562'],
    ['b', 'rfc9562'],
    ['c', 'microsoft'],
    ['e', 'future'],
  ])('バリアント nibble %s は %s', (nibble, variant) => {
    const r = inspectUuid(`017f22e2-79b0-7cc3-${nibble}8c4-dc0c0c07398f`);
    expect(r).toMatchObject({ ok: true, variant });
    // RFC 9562 以外のバリアントではバージョンを解釈しない
    if (variant !== 'rfc9562') expect(r).toMatchObject({ version: null, timestamp: null });
  });

  it('桁数が違えば固定文言のエラーと、入力の桁数を補足に返す', () => {
    expect(inspectUuid('017f22e2-79b0-7cc3-98c4')).toEqual({
      ok: false,
      error: 'UUID は 16 進数 32 桁です',
      detail: '入力は 20 桁です',
    });
  });

  it('16 進数以外の文字を列挙する', () => {
    expect(inspectUuid('017f22e2-79b0-7cc3-98c4-dc0c0c07398g')).toEqual({
      ok: false,
      error: 'UUID に使えない文字が含まれています（16 進数の 0〜9・a〜f とハイフンのみ）',
      detail: '使えない文字: g',
    });
  });

  it('見えない文字（ゼロ幅スペース・タブ）はコードポイントで示す', () => {
    const r = inspectUuid('017f22e2-79b0-7cc3-\u200b98c4-dc0c0c07\t398f');
    expect(r).toMatchObject({ ok: false, detail: '使えない文字: U+200B, U+0009' });
  });

  it('ハイフンの位置が違えばエラー', () => {
    expect(inspectUuid('017f22e279b0-7cc3-98c4-dc0c-0c07398f')).toMatchObject({
      ok: false,
      error: 'ハイフンの位置が違います（8-4-4-4-12 桁で区切ります）',
    });
  });

  it('ULID を貼ったら ULID 生成ツールへ案内する', () => {
    expect(inspectUuid('01ARZ3NDEKTSV4RRFFQ69G5FAV')).toEqual({
      ok: false,
      error: 'ULID の形式です。ULID 生成ツールで解析できます',
    });
  });
});
