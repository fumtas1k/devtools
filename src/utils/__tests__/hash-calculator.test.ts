import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  HASH_ALGORITHMS,
  HASH_HEX_LENGTHS,
  MAX_HASH_FILE_BYTES,
  hashBytes,
  hashFile,
  parseExpectedHash,
} from '../hash-calculator';

function reference(bytes: Uint8Array) {
  return Object.fromEntries(
    HASH_ALGORITHMS.map((algorithm) => [
      algorithm,
      createHash(algorithm.replace('-', '').toLowerCase()).update(bytes).digest('hex'),
    ])
  );
}

describe('ハッシュ生成', () => {
  it.each([new Uint8Array(), Uint8Array.of(0xff, 0x00, 0x0d, 0x0a)])(
    '空入力とバイナリに対して5方式のダイジェストを返す (%j)',
    async (bytes) => {
      expect(await hashBytes(bytes)).toEqual(reference(bytes));
      expect(await hashFile(new Blob([Uint8Array.from(bytes)]))).toEqual(reference(bytes));
    }
  );

  it('3チャンクを最大512 KiBずつ一巡して末尾まで5方式で計算する', async () => {
    const bytes = new Uint8Array(2 * 512 * 1024 + 1);
    bytes[0] = 0xff;
    bytes[512 * 1024] = 0x41;
    bytes[bytes.length - 1] = 0x61;
    const blob = new Blob([bytes]);
    const slice = vi.spyOn(blob, 'slice');
    const readWhole = vi.spyOn(blob, 'arrayBuffer');
    expect(await hashFile(blob)).toEqual(reference(bytes));
    expect(readWhole).not.toHaveBeenCalled();
    let offset = 0;
    for (const [start, end] of slice.mock.calls) {
      expect(start).toBe(offset);
      expect(end! - start!).toBeGreaterThan(0);
      expect(end! - start!).toBeLessThanOrEqual(512 * 1024);
      offset = end!;
    }
    expect(offset).toBe(bytes.length);
  });

  it('上限を1バイト超えるファイルを読み取り前に拒否する', async () => {
    const slice = vi.fn();
    await expect(hashFile({ size: MAX_HASH_FILE_BYTES + 1, slice })).rejects.toThrow('32 MiB');
    expect(slice).not.toHaveBeenCalled();
  });

  it('入力変更を通知すると、新しいチャンクを読まずに中断する', async () => {
    const controller = new AbortController();
    const slice = vi.fn(() => {
      controller.abort();
      return new Blob([Uint8Array.of(1)]);
    });
    await expect(hashFile({ size: 1024 * 1024, slice }, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(slice).toHaveBeenCalledTimes(1);
  });
});

describe('期待するハッシュ値の解釈', () => {
  const sha256 = createHash('sha256').update('abc').digest('hex');

  it.each(HASH_ALGORITHMS)('%s の桁数から方式を判定する', (algorithm) => {
    const hex = 'a'.repeat(HASH_HEX_LENGTHS[algorithm]);
    expect(parseExpectedHash(hex)).toEqual({ kind: 'ok', algorithm, hex });
  });

  it('大文字・小文字と前後・途中の空白や改行を無視する', () => {
    const pasted = `  ${sha256.slice(0, 32).toUpperCase()} \n\t${sha256.slice(32)}\u00a0`;
    expect(parseExpectedHash(pasted)).toEqual({ kind: 'ok', algorithm: 'SHA-256', hex: sha256 });
  });

  it('空白だけなら未入力として扱う', () => {
    expect(parseExpectedHash(' \n ')).toEqual({ kind: 'empty' });
  });

  it.each([`${sha256}  file.iso`, `${sha256} *file.iso\n`, ` ${sha256}\tfile name.iso`])(
    'sha256sum 形式の1行は先頭の値だけを使う (%j)',
    (input) => {
      expect(parseExpectedHash(input)).toEqual({ kind: 'ok', algorithm: 'SHA-256', hex: sha256 });
    }
  );

  it('全角の英数字とゼロ幅スペースを含んでも照合できる', () => {
    const wide = sha256.replace(/[0-9a-f]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
    expect(parseExpectedHash(`${wide.slice(0, 8)}\u200b${wide.slice(8)}`)).toEqual({
      kind: 'ok',
      algorithm: 'SHA-256',
      hex: sha256,
    });
  });

  it.each([`sha256:${sha256}`, `0x${sha256}`, 'g'.repeat(64), `${sha256.slice(0, 50)}  file.iso`])(
    '16進数以外の文字を含むと不正とする (%s)',
    (input) => {
      expect(parseExpectedHash(input)).toEqual({ kind: 'invalid' });
    }
  );

  it.each([31, 33, 63, 65])('どの方式とも合わない桁数 %i を知らせる', (length) => {
    expect(parseExpectedHash('0'.repeat(length))).toEqual({ kind: 'unknown-length', length });
  });
});
