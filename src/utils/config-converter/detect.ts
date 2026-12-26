import type { ConfigFormat } from './types';

/**
 * ファイル名から設定ファイルの形式を推定する。判別できなければ null。
 * `.env` は拡張子ではなく名前そのもの（`.env` / `.env.local` 等）で使われることが多いので、
 * 拡張子 `.env`（`app.env` 等）に加えて `.env` で始まる名前も dotenv とみなす。
 */
export function detectConfigFormat(fileName: string): ConfigFormat | null {
  const name = fileName.toLowerCase();
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.yaml') || name.endsWith('.yml')) return 'yaml';
  if (name.endsWith('.toml')) return 'toml';
  if (name.endsWith('.env') || name === '.env' || name.startsWith('.env.')) return 'dotenv';
  return null;
}
