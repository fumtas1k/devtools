import { md5, sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const MAX_HASH_FILE_BYTES = 32 * 1024 * 1024;
const HASH_CHUNK_BYTES = 512 * 1024;

export const SHA2_ALGORITHMS = ['SHA-256', 'SHA-384', 'SHA-512'] as const;
export const LEGACY_HASH_ALGORITHMS = ['SHA-1', 'MD5'] as const;
export const HASH_ALGORITHMS = [...SHA2_ALGORITHMS, ...LEGACY_HASH_ALGORITHMS] as const;
export type HashAlgorithm = (typeof HASH_ALGORITHMS)[number];
export type HashResults = Record<HashAlgorithm, string>;

const algorithms = {
  'SHA-256': sha256,
  'SHA-384': sha384,
  'SHA-512': sha512,
  'SHA-1': sha1,
  MD5: md5,
};

async function digestChunks(
  size: number,
  read: (start: number, end: number) => Uint8Array | Promise<Uint8Array>,
  signal?: AbortSignal
): Promise<HashResults> {
  const states = HASH_ALGORITHMS.map((algorithm) => ({
    algorithm,
    hash: algorithms[algorithm].create(),
  }));
  try {
    signal?.throwIfAborted();
    for (let start = 0; start < size; start += HASH_CHUNK_BYTES) {
      const chunk = await read(start, Math.min(start + HASH_CHUNK_BYTES, size));
      signal?.throwIfAborted();
      // 同じチャンクを5方式で共有し、ファイル全体はメモリに展開しない。
      for (const { hash } of states) hash.update(chunk);
      if (start + HASH_CHUNK_BYTES < size) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
    }
    return Object.fromEntries(
      states.map(({ algorithm, hash }) => [algorithm, bytesToHex(hash.digest())])
    ) as HashResults;
  } finally {
    for (const { hash } of states) hash.destroy();
  }
}

export function hashBytes(bytes: Uint8Array, signal?: AbortSignal): Promise<HashResults> {
  return digestChunks(bytes.length, (start, end) => bytes.subarray(start, end), signal);
}

export async function hashFile(
  file: Pick<Blob, 'size' | 'slice'>,
  signal?: AbortSignal
): Promise<HashResults> {
  if (file.size > MAX_HASH_FILE_BYTES) {
    throw new RangeError('32 MiB以下のファイルを選んでください。');
  }
  return digestChunks(
    file.size,
    async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()),
    signal
  );
}

/** 16進数の桁数から照合する方式を決める（5方式の桁数はすべて異なる）。 */
export const HASH_HEX_LENGTHS: Record<HashAlgorithm, number> = {
  'SHA-256': 64,
  'SHA-384': 96,
  'SHA-512': 128,
  'SHA-1': 40,
  MD5: 32,
};

export type ExpectedHash =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'unknown-length'; length: number }
  | { kind: 'ok'; algorithm: HashAlgorithm; hex: string };

const HEX = /^[0-9a-f]+$/;

/**
 * 期待するハッシュ値を照合用に整える。全角英数字は半角にそろえ、空白（前後・途中・改行・
 * ゼロ幅）と大文字・小文字の違いは無視し、桁数から方式を判定する。
 * `sha256sum` の出力（`<値>  <ファイル名>`）のように先頭が値で後ろに名前が続く1行は、先頭の値だけを使う。
 */
export function parseExpectedHash(input: string): ExpectedHash {
  const normalized = input
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .toLowerCase();
  let hex = normalized.replace(/\s/g, '');
  if (hex === '') return { kind: 'empty' };
  if (!HEX.test(hex)) {
    const head = /^\s*([0-9a-f]+)\s+\*?\S/.exec(normalized)?.[1];
    if (!head || !HASH_ALGORITHMS.some((name) => HASH_HEX_LENGTHS[name] === head.length)) {
      return { kind: 'invalid' };
    }
    hex = head;
  }
  const algorithm = HASH_ALGORITHMS.find((name) => HASH_HEX_LENGTHS[name] === hex.length);
  return algorithm
    ? { kind: 'ok', algorithm, hex }
    : { kind: 'unknown-length', length: hex.length };
}
