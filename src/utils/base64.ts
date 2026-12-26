/**
 * PEM ブロックからバイト列を取り出す。
 *
 * `-----BEGIN <label>-----` / `-----END <label>-----` に挟まれた Base64 文字列を
 * デコードして Uint8Array を返す。標準 Base64（`+/=`）を使用する PEM 形式に対応。
 *
 * @param pem - PEM 形式の文字列（例: RSA 公開鍵・ECDSA 公開鍵）
 * @param label - PEM ヘッダーのラベル（例: `'PUBLIC KEY'`, `'PRIVATE KEY'`）
 * @throws PEM ヘッダー/フッターが見つからない場合、または Base64 として不正な場合
 */
export function pemBlockToBytes(pem: string, label: string): Uint8Array<ArrayBuffer> {
  const header = `-----BEGIN ${label}-----`;
  const footer = `-----END ${label}-----`;
  const start = pem.indexOf(header);
  const end = pem.indexOf(footer);
  if (start === -1 || end === -1 || start + header.length > end) {
    throw new Error(`PEM ブロック（${label}）が見つかりません`);
  }
  const b64 = pem.slice(start + header.length, end).replace(/\s/g, '');
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    throw new Error('PEM の Base64 が不正です');
  }
  const out = new Uint8Array(binary.length) as Uint8Array<ArrayBuffer>;
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** `String.fromCharCode` に一度に渡すバイト数（引数の個数上限によるスタック溢れを避ける） */
const CHUNK_SIZE = 0x8000;

/**
 * バイト列を Base64 エンコードする（ブラウザ組み込み API のみ使用）
 *
 * @param bytes - 任意のバイト列（ファイル内容など）
 * @param urlSafe - true のとき URL-safe Base64（+→- /→_ パディング除去）を返す
 */
export function bytesToBase64(bytes: Uint8Array, urlSafe: boolean): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  const b64 = btoa(binary);
  if (!urlSafe) return b64;
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * 文字列を Base64 エンコードする（ブラウザ組み込み API のみ使用）
 *
 * @param text - UTF-8 文字列
 * @param urlSafe - true のとき URL-safe Base64（+→- /→_ パディング除去）を返す
 */
export function encodeBase64(text: string, urlSafe: boolean): string {
  return bytesToBase64(new TextEncoder().encode(text), urlSafe);
}

/**
 * バイト列を Data URI（RFC 2397）にする。Data URI の Base64 は常に標準形式。
 *
 * @param bytes - 埋め込むバイト列
 * @param mime - メディアタイプ。空なら `application/octet-stream`
 */
export function bytesToDataUri(bytes: Uint8Array, mime: string): string {
  return `data:${mime || 'application/octet-stream'};base64,${bytesToBase64(bytes, false)}`;
}

/**
 * Base64 文字列をバイト列にデコードする（ブラウザ組み込み API のみ使用）
 *
 * 空白・改行は無視する（MIME の 76 桁折り返しなどを貼り付けられるように）。
 *
 * @param text - Base64 または URL-safe Base64 文字列
 * @param urlSafe - true のとき URL-safe 入力として正規化してからデコード
 * @throws デコード失敗時は日本語メッセージをもつ Error
 */
export function decodeBase64ToBytes(text: string, urlSafe: boolean): Uint8Array<ArrayBuffer> {
  // URL-safe → 標準 Base64 に正規化
  // atob と同じ ASCII 空白だけを除く（全角空白などは不正な文字として扱う）
  let normalized = text.replace(/[\t\n\f\r ]/g, '');
  if (urlSafe) {
    normalized = normalized.replace(/-/g, '+').replace(/_/g, '/');
    // パディング補完
    const pad = normalized.length % 4;
    if (pad === 2) normalized += '==';
    else if (pad === 3) normalized += '=';
  }

  // atob でバイナリ文字列に変換
  let binary: string;
  try {
    binary = atob(normalized);
  } catch {
    throw new Error('有効なBase64文字列ではありません');
  }
  return Uint8Array.from(binary, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

/**
 * バイト列を UTF-8 テキストとして読む。UTF-8 として不正なら null。
 */
export function bytesToUtf8OrNull(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Base64 文字列を UTF-8 テキストにデコードする（ブラウザ組み込み API のみ使用）
 *
 * テキストとして読めない結果をエラーにしたい呼び出し側向け。Base64 ツール本体は
 * バイナリも扱う `decodeBase64Input` を使う。
 *
 * @param text - Base64 または URL-safe Base64 文字列
 * @param urlSafe - true のとき URL-safe 入力として正規化してからデコード
 * @throws デコード失敗時は日本語メッセージをもつ Error
 */
export function decodeBase64(text: string, urlSafe: boolean): string {
  const decoded = bytesToUtf8OrNull(decodeBase64ToBytes(text, urlSafe));
  if (decoded === null) throw new Error('テキストとして表示できないデータです');
  return decoded;
}

/** Data URI を Base64 部分とメディアタイプに分けた結果 */
export interface ParsedDataUri {
  /** メディアタイプ（パラメータを除く、小文字）。省略時は空文字 */
  mime: string;
  /** `,` 以降の Base64 文字列 */
  base64: string;
}

/**
 * 文字列が `data:` で始まれば Data URI として分解する。そうでなければ null。
 *
 * @throws `;base64` を持たない（パーセントエンコードの）Data URI、または `,` が無い場合
 */
export function parseDataUri(text: string): ParsedDataUri | null {
  const trimmed = text.trim();
  if (!/^data:/i.test(trimmed)) return null;
  const comma = trimmed.indexOf(',');
  if (comma === -1) throw new Error('Data URI に「,」がありません');
  const params = trimmed.slice(5, comma).split(';');
  if (!params.slice(1).some((p) => p.trim().toLowerCase() === 'base64')) {
    throw new Error('Base64 形式ではない Data URI です（;base64 がありません）');
  }
  return { mime: params[0].trim().toLowerCase(), base64: trimmed.slice(comma + 1) };
}

/** 先頭バイトから推定したファイル形式 */
export interface DetectedFileType {
  mime: string;
  ext: string;
  /** 画面表示用の名前 */
  label: string;
  /** `<img>` でプレビューしてよいラスター画像か */
  previewable: boolean;
}

const SIGNATURES: readonly {
  magic: readonly number[];
  offset?: number;
  extra?: { magic: readonly number[]; offset: number };
  type: DetectedFileType;
}[] = [
  {
    magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    type: { mime: 'image/png', ext: 'png', label: 'PNG 画像', previewable: true },
  },
  {
    magic: [0xff, 0xd8, 0xff],
    type: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG 画像', previewable: true },
  },
  {
    magic: [0x47, 0x49, 0x46, 0x38],
    type: { mime: 'image/gif', ext: 'gif', label: 'GIF 画像', previewable: true },
  },
  {
    magic: [0x52, 0x49, 0x46, 0x46],
    extra: { magic: [0x57, 0x45, 0x42, 0x50], offset: 8 },
    type: { mime: 'image/webp', ext: 'webp', label: 'WebP 画像', previewable: true },
  },
  {
    magic: [0x25, 0x50, 0x44, 0x46, 0x2d],
    type: { mime: 'application/pdf', ext: 'pdf', label: 'PDF', previewable: false },
  },
  {
    magic: [0x50, 0x4b, 0x03, 0x04],
    type: { mime: 'application/zip', ext: 'zip', label: 'ZIP', previewable: false },
  },
  {
    magic: [0x1f, 0x8b],
    type: { mime: 'application/gzip', ext: 'gz', label: 'gzip', previewable: false },
  },
];

function hasBytesAt(bytes: Uint8Array, magic: readonly number[], offset: number): boolean {
  if (bytes.length < offset + magic.length) return false;
  return magic.every((b, i) => bytes[offset + i] === b);
}

/**
 * 先頭バイト（マジックナンバー）からファイル形式を推定する。判定できなければ null。
 */
export function detectFileType(bytes: Uint8Array): DetectedFileType | null {
  for (const sig of SIGNATURES) {
    if (!hasBytesAt(bytes, sig.magic, sig.offset ?? 0)) continue;
    if (sig.extra && !hasBytesAt(bytes, sig.extra.magic, sig.extra.offset)) continue;
    return sig.type;
  }
  return null;
}

/** メディアタイプ → 保存時の拡張子（固定表で引き、入力由来の文字列をファイル名に使わない） */
const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/gzip': 'gz',
  'application/json': 'json',
  'application/octet-stream': 'bin',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'video/mp4': 'mp4',
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/css': 'css',
  'text/csv': 'csv',
};

/**
 * 保存時の拡張子を決める。マジックナンバーの判定を優先し、次に Data URI のメディアタイプ、
 * どちらも無ければ `bin`。
 */
export function extensionFor(detected: DetectedFileType | null, mime: string | null): string {
  if (detected) return detected.ext;
  if (mime && Object.hasOwn(MIME_EXTENSIONS, mime)) return MIME_EXTENSIONS[mime];
  return 'bin';
}

/** 16 進ダンプの結果 */
export interface HexDump {
  text: string;
  /** maxBytes で打ち切ったか */
  truncated: boolean;
}

/**
 * バイト列を 16 進ダンプ（オフセット・16 バイトごとの 16 進・ASCII）にする。
 *
 * 例: `00000000  48 65 6c 6c 6f                                   |Hello|`
 *
 * @param maxBytes - 表示する最大バイト数。超えた分は表示しない（truncated=true）
 */
export function formatHexDump(bytes: Uint8Array, maxBytes: number): HexDump {
  const shown = bytes.subarray(0, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < shown.length; offset += 16) {
    const row = shown.subarray(offset, offset + 16);
    const hex = Array.from(row, (b) => b.toString(16).padStart(2, '0'));
    const left = hex.slice(0, 8).join(' ');
    const right = hex.slice(8).join(' ');
    const ascii = Array.from(row, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'));
    lines.push(
      `${offset.toString(16).padStart(8, '0')}  ${left.padEnd(23)}  ${right.padEnd(23)}  |${ascii.join('')}|`
    );
  }
  return { text: lines.join('\n'), truncated: bytes.length > maxBytes };
}

/**
 * NUL や、改行・タブ・ESC（ANSI エスケープ）以外の C0 制御文字を含むか。
 * UTF-8 として正しくても、こうしたデータはテキスト欄では空や崩れて見えるためバイナリとして扱う。
 */
function hasControlChars(text: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000e-\u001a\u001c-\u001f\u007f]/.test(text);
}

/** テキストとして表示できないデコード結果 */
export interface BinaryDecodeResult {
  bytes: Uint8Array<ArrayBuffer>;
  /** Data URI で指定されていたメディアタイプ（無ければ null） */
  declaredMime: string | null;
  detected: DetectedFileType | null;
  /** 16 進ダンプを打ち切ったか */
  truncated: boolean;
}

/**
 * Base64 ツールのデコード処理。Data URI も受け付け、テキストにならない結果は 16 進ダンプにする。
 *
 * @param text - Base64 / URL-safe Base64 / Data URI
 * @param urlSafe - true のとき URL-safe 入力として正規化してからデコード（標準形式も読める）
 * @param hexDumpLimit - 16 進ダンプに出す最大バイト数
 * @returns output は表示用文字列（テキストまたは 16 進ダンプ）、meta はバイナリのときだけ値を持つ
 * @throws 不正な Base64・Data URI、または Data URI の中身が空のとき
 */
export function decodeBase64Input(
  text: string,
  urlSafe: boolean,
  hexDumpLimit: number
): { output: string; meta: BinaryDecodeResult | null } {
  const dataUri = parseDataUri(text);
  const bytes = decodeBase64ToBytes(dataUri ? dataUri.base64 : text, urlSafe);
  if (bytes.length === 0) {
    // 空白だけの入力は空入力と同じに扱う。Data URI の中身が空なのは貼り間違いとみなす
    if (dataUri) throw new Error('Data URI の中身が空です');
    return { output: '', meta: null };
  }
  const decoded = bytesToUtf8OrNull(bytes);
  if (decoded !== null && !hasControlChars(decoded)) return { output: decoded, meta: null };
  const dump = formatHexDump(bytes, hexDumpLimit);
  return {
    output: dump.text,
    meta: {
      bytes,
      declaredMime: dataUri?.mime || null,
      detected: detectFileType(bytes),
      truncated: dump.truncated,
    },
  };
}
