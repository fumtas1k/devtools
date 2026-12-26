import { formatBytes } from '@/utils/format';

export type TextFileResult = { ok: true; text: string } | { ok: false; message: string };

/** `TextDecoder` の失敗を例外ではなく null で返す（戻り値を必ず使う。common.md 9.3） */
function decode(bytes: Uint8Array, label: 'utf-8' | 'utf-16le' | 'utf-16be'): string | null {
  try {
    // ignoreBOM: false（既定）なので先頭の BOM は結果に含まれない
    return new TextDecoder(label, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** 先頭の BOM から文字コードを決める。BOM が無ければ UTF-8 とみなす */
function detectLabel(bytes: Uint8Array): 'utf-8' | 'utf-16le' | 'utf-16be' {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return 'utf-8';
}

/**
 * テキストファイルをブラウザ内で読み、文字列にする（外部には送らない）。
 *
 * - 文字コードは UTF-8（BOM の有無を問わない）と、BOM 付きの UTF-16 だけを受け付ける。
 *   Shift_JIS 等の自動判定は誤変換で中身が静かに変わるため行わず、エラーで知らせる。
 * - 種類は拡張子や MIME（OS 依存で空のこともある）ではなく中身で判断する。
 *   NUL を含むものはバイナリとして断る。
 */
export async function readTextFile(file: File, maxBytes: number): Promise<TextFileResult> {
  if (file.size === 0) return { ok: false, message: 'ファイルが空です。' };
  if (file.size > maxBytes) {
    return {
      ok: false,
      message: `${formatBytes(maxBytes)} を超えるファイルは読み込めません（選択: ${formatBytes(file.size)}）。`,
    };
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    // 選択後に削除・移動されたファイルなど（フォルダは OS によって size 0 になり、上で空として断る）
    return { ok: false, message: 'ファイルを読み込めませんでした。' };
  }

  const text = decode(bytes, detectLabel(bytes));
  if (text === null) {
    return {
      ok: false,
      message:
        'UTF-8 のテキストとして読めませんでした。Shift_JIS などは文字コード変換ツールで UTF-8 にしてから読み込んでください。',
    };
  }
  if (text.includes('\u0000')) {
    return { ok: false, message: 'テキストファイルではないため読み込めません。' };
  }
  return { ok: true, text };
}
