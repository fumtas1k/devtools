// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readTextFile } from '@/utils/text-file';

const fileOf = (parts: BlobPart[], name = 'a.json') => new File(parts, name);

describe('readTextFile', () => {
  it('UTF-8 を読み、BOM は結果に含めない', async () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    expect(await readTextFile(fileOf([bom, '{"名前":"値"}']), 1024)).toEqual({
      ok: true,
      text: '{"名前":"値"}',
    });
    expect(await readTextFile(fileOf(['{"a":1}']), 1024)).toEqual({ ok: true, text: '{"a":1}' });
  });

  it.each([
    ['LE', [0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00]],
    ['BE', [0xfe, 0xff, 0x00, 0x7b, 0x00, 0x7d]],
  ])('BOM 付き UTF-16 %s を読む', async (_name, bytes) => {
    expect(await readTextFile(fileOf([new Uint8Array(bytes)]), 1024)).toEqual({
      ok: true,
      text: '{}',
    });
  });

  it('Shift_JIS など UTF-8 として不正なバイト列は断る', async () => {
    // 「あい」の Shift_JIS
    const result = await readTextFile(fileOf([new Uint8Array([0x82, 0xa0, 0x82, 0xa2])]), 1024);
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.message).toContain('UTF-8');
  });

  it('NUL を含むバイナリは断る', async () => {
    const result = await readTextFile(fileOf([new Uint8Array([0x7b, 0x00, 0x7d])]), 1024);
    expect(result).toEqual({ ok: false, message: 'テキストファイルではないため読み込めません。' });
  });

  it('空のファイルと上限を超えるファイルは断る', async () => {
    expect(await readTextFile(fileOf([]), 1024)).toEqual({
      ok: false,
      message: 'ファイルが空です。',
    });
    const result = await readTextFile(fileOf(['x'.repeat(1025)]), 1024);
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.message).toContain('1.0 KB を超える');
  });

  it('上限ちょうどのファイルは読む', async () => {
    expect(await readTextFile(fileOf(['x'.repeat(1024)]), 1024)).toEqual({
      ok: true,
      text: 'x'.repeat(1024),
    });
  });

  it('読み出しに失敗したら断る', async () => {
    const file = fileOf(['{}']);
    file.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
    expect(await readTextFile(file, 1024)).toEqual({
      ok: false,
      message: 'ファイルを読み込めませんでした。',
    });
  });
});
