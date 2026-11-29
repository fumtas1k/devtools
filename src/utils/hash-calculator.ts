import { md5 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const MAX_HASH_FILE_BYTES = 32 * 1024 * 1024;
const MD5_CHUNK_BYTES = 512 * 1024;

const SHA2_ALGORITHMS = ['SHA-256', 'SHA-384', 'SHA-512'] as const;
export const LEGACY_HASH_ALGORITHMS = ['SHA-1', 'MD5'] as const;
export const HASH_ALGORITHMS = [...SHA2_ALGORITHMS, ...LEGACY_HASH_ALGORITHMS] as const;
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number];

export async function hashBytes(algorithm: HashAlgorithm, bytes: BufferSource): Promise<string> {
  if (algorithm === 'MD5') {
    const input = ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes);
    const digest = md5.create();
    for (let offset = 0; offset < input.length; offset += MD5_CHUNK_BYTES) {
      // 大きな入力ではチャンク間でブラウザに制御を戻し、UIを固めない。
      if (offset > 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      digest.update(input.subarray(offset, offset + MD5_CHUNK_BYTES));
    }
    return bytesToHex(digest.digest());
  }
  const digest = await globalThis.crypto.subtle.digest(algorithm, bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hashFile(
  algorithm: HashAlgorithm,
  file: Pick<File, 'size' | 'arrayBuffer'>
): Promise<string> {
  if (file.size > MAX_HASH_FILE_BYTES) {
    throw new RangeError('32 MiB以下のファイルを選んでください。');
  }
  return hashBytes(algorithm, await file.arrayBuffer());
}
