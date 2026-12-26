/**
 * 既存の ULID / UUID を解析するユーティリティ。
 * 生成ツール（ULID生成・UUID 生成）に貼り付けた ID のタイムスタンプ・バージョン・バリアントを読む。
 */

/** Crockford Base32 の文字集合（ULID 仕様。I・L・O・U を除く） */
const CROCKFORD_BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID らしい文字列（26 文字の英数字）か。UUID 側での誤入力ヒントに使う */
const ULID_LIKE = /^[0-9A-Za-z]{26}$/;

/** UUID らしい文字列（区切りを除いて 16 進数 32 桁）か。ULID 側での誤入力ヒントに使う */
const UUID_LIKE =
  /^(?:urn:uuid:)?\{?[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}\}?$/;

/** 解析に失敗したときの結果 */
export interface InspectError {
  ok: false;
  /** 入力中に文言が変わらないよう固定の文言にする（role="alert" の再読み上げを抑える） */
  error: string;
  /** 入力ごとに変わる補足（文字数・使えない文字など）。エラーではなくヒント欄に出す */
  detail?: string;
}

/** ULID の解析結果 */
export interface UlidInspection {
  ok: true;
  /** 大文字に正規化した ULID */
  normalized: string;
  /** タイムスタンプ部（先頭 10 文字） */
  timePart: string;
  /** ランダム部（後半 16 文字） */
  randomPart: string;
  /** Unix エポックからのミリ秒 */
  unixMs: number;
  /** ISO 8601（UTC） */
  iso: string;
}

export type UuidVariant = 'ncs' | 'rfc9562' | 'microsoft' | 'future';

/** UUID の解析結果 */
export interface UuidInspection {
  ok: true;
  /** 小文字・8-4-4-4-12 に正規化した UUID */
  normalized: string;
  /** Nil UUID（全ビット 0）または Max UUID（全ビット 1） */
  special: 'nil' | 'max' | null;
  variant: UuidVariant;
  /** バージョン番号。バリアントが RFC 9562 以外、または Nil / Max のときは null */
  version: number | null;
  /** タイムスタンプを持つバージョン（v1 / v6 / v7）のときだけ値が入る */
  timestamp: { unixMs: number; iso: string } | null;
  /** v1 / v6 の clock_seq（14 bit）と node（48 bit） */
  clockSeq: number | null;
  node: string | null;
}

export const UUID_VARIANT_LABELS: Record<UuidVariant, string> = {
  ncs: 'NCS 互換（予約）',
  rfc9562: 'RFC 9562（RFC 4122）',
  microsoft: 'Microsoft 互換（予約）',
  future: '将来用（予約）',
};

export const UUID_VERSION_LABELS: Record<number, string> = {
  1: '時刻ベース（グレゴリオ暦・ノード ID）',
  2: 'DCE セキュリティ',
  3: '名前ベース（MD5）',
  4: 'ランダム',
  5: '名前ベース（SHA-1）',
  6: '時刻ベース（v1 の並べ替え・ソート可能）',
  7: 'Unix 時刻ベース（ソート可能）',
  8: 'カスタム（実装依存）',
};

/** グレゴリオ暦の開始（1582-10-15）から Unix エポックまでの 100 ナノ秒単位の差 */
const GREGORIAN_OFFSET_100NS = 0x01b21dd213814000n;

function toIso(unixMs: number): string {
  return new Date(unixMs).toISOString();
}

/** 見えない文字（制御文字・書式文字・空白類）は U+XXXX で示す */
function displayChar(ch: string): string {
  if (/[\p{Cc}\p{Cf}\p{Z}]/u.test(ch)) {
    return `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return ch;
}

/** 重複を除いた不正文字を「A, B」の形で返す */
function listInvalidChars(input: string, isValid: (ch: string) => boolean): string {
  const seen = new Set<string>();
  for (const ch of input) {
    if (!isValid(ch)) seen.add(displayChar(ch));
  }
  return [...seen].join(', ');
}

/**
 * ULID を解析する。前後の空白は無視し、大文字小文字は区別しない（ULID 仕様どおり）。
 * 空文字のときはエラーを返さず null を返す。
 */
export function inspectUlid(raw: string): UlidInspection | InspectError | null {
  const input = raw.trim();
  if (input === '') return null;

  if (input.length !== 26) {
    if (UUID_LIKE.test(input)) {
      return { ok: false, error: 'UUID の形式です。UUID 生成ツールで解析できます' };
    }
    return { ok: false, error: 'ULID は 26 文字です', detail: `入力は ${input.length} 文字です` };
  }

  const upper = input.toUpperCase();
  const invalid = listInvalidChars(upper, (ch) => CROCKFORD_BASE32.includes(ch));
  if (invalid !== '') {
    return {
      ok: false,
      error: 'ULID に使えない文字が含まれています（Crockford Base32 では I・L・O・U を使いません）',
      detail: `使えない文字: ${invalid}`,
    };
  }

  // 先頭 10 文字 = 48 bit のタイムスタンプ。10 文字 × 5 bit = 50 bit なので先頭は 0〜7 に限られる
  if (CROCKFORD_BASE32.indexOf(upper[0]) > 7) {
    return {
      ok: false,
      error: 'ULID の最大値（7ZZZZZZZZZZZZZZZZZZZZZZZZZ）を超えています',
      detail: `先頭の文字は 0〜7 です（入力は ${upper[0]}）`,
    };
  }

  let unixMs = 0;
  for (const ch of upper.slice(0, 10)) {
    // 48 bit は Number の安全な整数範囲（2^53）に収まる
    unixMs = unixMs * 32 + CROCKFORD_BASE32.indexOf(ch);
  }

  return {
    ok: true,
    normalized: upper,
    timePart: upper.slice(0, 10),
    randomPart: upper.slice(10),
    unixMs,
    iso: toIso(unixMs),
  };
}

function variantOf(nibble: number): UuidVariant {
  if (nibble < 0x8) return 'ncs';
  if (nibble < 0xc) return 'rfc9562';
  if (nibble < 0xe) return 'microsoft';
  return 'future';
}

/** v1 / v6 の 60 bit タイムスタンプ（100 ns 単位・1582-10-15 起点）を Unix ミリ秒にする */
function gregorianToUnixMs(ts100ns: bigint): number {
  const diff = ts100ns - GREGORIAN_OFFSET_100NS;
  // 負（1970 年より前）でも切り捨て方向をそろえるため floor する
  const ms = diff >= 0n ? diff / 10000n : -((-diff + 9999n) / 10000n);
  return Number(ms);
}

/**
 * UUID を解析する。前後の空白、`{...}`、`urn:uuid:` 接頭辞、ハイフンなしの 32 桁、大文字を受け付ける。
 * 空文字のときはエラーを返さず null を返す。
 */
export function inspectUuid(raw: string): UuidInspection | InspectError | null {
  let input = raw.trim();
  if (input === '') return null;

  if (/^urn:uuid:/i.test(input)) input = input.slice('urn:uuid:'.length);
  if (input.startsWith('{') && input.endsWith('}')) input = input.slice(1, -1);

  if (!input.includes('-') && ULID_LIKE.test(input) && !/^[0-9a-fA-F]+$/.test(input)) {
    return { ok: false, error: 'ULID の形式です。ULID 生成ツールで解析できます' };
  }

  const invalid = listInvalidChars(input, (ch) => /[0-9a-fA-F-]/.test(ch));
  if (invalid !== '') {
    return {
      ok: false,
      error: 'UUID に使えない文字が含まれています（16 進数の 0〜9・a〜f とハイフンのみ）',
      detail: `使えない文字: ${invalid}`,
    };
  }

  const hex = input.replace(/-/g, '').toLowerCase();
  if (hex.length !== 32) {
    return { ok: false, error: 'UUID は 16 進数 32 桁です', detail: `入力は ${hex.length} 桁です` };
  }
  if (
    input.includes('-') &&
    !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(input)
  ) {
    return {
      ok: false,
      error: 'ハイフンの位置が違います（8-4-4-4-12 桁で区切ります）',
    };
  }

  const normalized = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const special = /^0{32}$/.test(hex) ? 'nil' : /^f{32}$/.test(hex) ? 'max' : null;
  const variant = variantOf(parseInt(hex[16], 16));
  const version = special === null && variant === 'rfc9562' ? parseInt(hex[12], 16) : null;

  let timestamp: UuidInspection['timestamp'] = null;
  let clockSeq: number | null = null;
  let node: string | null = null;

  if (version === 7) {
    const unixMs = parseInt(hex.slice(0, 12), 16);
    timestamp = { unixMs, iso: toIso(unixMs) };
  } else if (version === 1 || version === 6) {
    // v1: time_low(32) time_mid(16) ver+time_hi(12)
    // v6: time_high(32) time_mid(16) ver+time_low(12)（上位から順に並べ替えたもの）
    const ts =
      version === 1
        ? (BigInt(`0x${hex.slice(13, 16)}`) << 48n) |
          (BigInt(`0x${hex.slice(8, 12)}`) << 32n) |
          BigInt(`0x${hex.slice(0, 8)}`)
        : (BigInt(`0x${hex.slice(0, 8)}`) << 28n) |
          (BigInt(`0x${hex.slice(8, 12)}`) << 12n) |
          BigInt(`0x${hex.slice(13, 16)}`);
    const unixMs = gregorianToUnixMs(ts);
    timestamp = { unixMs, iso: toIso(unixMs) };
    clockSeq = parseInt(hex.slice(16, 20), 16) & 0x3fff;
    node = hex.slice(20).match(/../g)!.join(':');
  }

  return { ok: true, normalized, special, variant, version, timestamp, clockSeq, node };
}
