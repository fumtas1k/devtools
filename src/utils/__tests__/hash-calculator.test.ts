import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { HASH_ALGORITHMS, MAX_HASH_FILE_BYTES, hashBytes, hashFile } from '../hash-calculator';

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

  it('上限ちょうどのファイルを、最大512 KiBずつ一巡して末尾まで5方式で計算する', async () => {
    const bytes = new Uint8Array(MAX_HASH_FILE_BYTES);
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
    expect(offset).toBe(MAX_HASH_FILE_BYTES);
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
