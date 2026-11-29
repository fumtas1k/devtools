import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { MAX_HASH_FILE_BYTES, HASH_ALGORITHMS, hashBytes, hashFile } from '../hash-calculator';

describe('ハッシュ生成', () => {
  it('空入力に標準のダイジェストを返す', async () => {
    expect(await hashBytes('SHA-256', new Uint8Array())).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it.each(HASH_ALGORITHMS)('%sでバイナリを正しく計算する', async (algorithm) => {
    const bytes = Uint8Array.of(0xff, 0x00, 0x0d, 0x0a);
    const expected = createHash(algorithm.toLowerCase().replace('-', ''))
      .update(bytes)
      .digest('hex');
    expect(await hashFile(algorithm, new Blob([bytes]))).toBe(expected);
  });

  it('SHA-1でabcの既知値を返す', async () => {
    expect(HASH_ALGORITHMS).toContain('SHA-1');
    expect(await hashBytes('SHA-1', new TextEncoder().encode('abc'))).toBe(
      'a9993e364706816aba3e25717850c26c9cd0d89d'
    );
  });

  it('MD5で空入力と部分ビューの既知値を返す', async () => {
    expect(await hashBytes('MD5', new Uint8Array())).toBe('d41d8cd98f00b204e9800998ecf8427e');
    const bytes = Uint8Array.of(0xff, 0x61, 0x62, 0x63, 0xff);
    expect(await hashBytes('MD5', new DataView(bytes.buffer, 1, 3))).toBe(
      '900150983cd24fb0d6963f7d28e17f72'
    );
  });

  it.each(['SHA-512', 'MD5'] as const)(
    '%sで上限32 MiBのバイナリを末尾まで計算する',
    async (algorithm) => {
      const bytes = new Uint8Array(MAX_HASH_FILE_BYTES);
      bytes[bytes.length - 1] = 0xff;
      const file = new Blob([bytes]);
      expect(await hashFile(algorithm, file)).toBe(
        createHash(algorithm.toLowerCase().replace('-', '')).update(bytes).digest('hex')
      );
    }
  );

  it('上限を1バイト超えるファイルを読み取り前に拒否する', async () => {
    const arrayBuffer = vi.fn();
    await expect(
      hashFile('SHA-256', { size: MAX_HASH_FILE_BYTES + 1, arrayBuffer })
    ).rejects.toThrow('32 MiB');
    expect(arrayBuffer).not.toHaveBeenCalled();
  });
});
