export type HashAlgo = 'SHA-1' | 'SHA-256' | 'SHA-512';
export type Digits = 6 | 7 | 8;
export type Period = 30 | 60;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// RFC 4648 §6 で許容される padding 除去後の長さ (mod 8)。
// 1/3/6 文字 mod 8 は末尾 bit が中途半端で 1 byte 未満しか作れないため無効。
const VALID_BASE32_REMAINDERS = new Set([0, 2, 4, 5, 7]);

export function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  if (!input) return new Uint8Array(0);
  const s = input.toUpperCase().replace(/=+$/, '');
  if (!VALID_BASE32_REMAINDERS.has(s.length % 8)) {
    throw new Error(`Invalid Base32 length: ${s.length}`);
  }
  let bits = 0;
  let bitCount = 0;
  const output: number[] = [];

  for (const ch of s) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error(`Invalid Base32 character: "${ch}"`);
    bits = (bits << 5) | idx;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      output.push((bits >>> bitCount) & 0xff);
    }
  }

  return new Uint8Array(output);
}

/**
 * RFC 4226 §4 R6 推奨の 160 bit (20 byte) ランダム HMAC secret を生成し、
 * Base32 文字列 (32 文字、padding なし) として返す。
 * Web Crypto の `crypto.getRandomValues` を使用し CSPRNG 強度を保証する。
 */
export function generateRandomBase32Secret(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  // 20 byte = 160 bit / 5 bit per char = 32 char exact なので base32Encode の
  // padding loop (`% 8 !== 0`) は発火せず padding `=` は付かない。
  return base32Encode(bytes);
}

export function base32Encode(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  let bits = 0;
  let bitCount = 0;
  let output = '';

  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      output += BASE32_ALPHABET[(bits >>> bitCount) & 0x1f];
    }
  }

  if (bitCount > 0) {
    output += BASE32_ALPHABET[(bits << (5 - bitCount)) & 0x1f];
  }

  while (output.length % 8 !== 0) {
    output += '=';
  }

  return output;
}

export async function hotp(
  secret: Uint8Array<ArrayBuffer>,
  counter: bigint,
  opts: { algorithm: HashAlgo; digits: Digits }
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    secret,
    { name: 'HMAC', hash: opts.algorithm },
    false,
    ['sign']
  );

  const counterBytes = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = Number(c & 0xffn);
    c >>= 8n;
  }

  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));

  const offset = mac[mac.length - 1] & 0x0f;
  const code =
    (((mac[offset] & 0x7f) << 24) |
      ((mac[offset + 1] & 0xff) << 16) |
      ((mac[offset + 2] & 0xff) << 8) |
      (mac[offset + 3] & 0xff)) %
    10 ** opts.digits;

  return code.toString().padStart(opts.digits, '0');
}

export async function totp(
  secret: Uint8Array<ArrayBuffer>,
  opts: { algorithm: HashAlgo; digits: Digits; period: Period; timestamp?: number }
): Promise<string> {
  const ts = opts.timestamp ?? Date.now();
  const counter = BigInt(Math.floor(ts / (opts.period * 1000)));
  return hotp(secret, counter, { algorithm: opts.algorithm, digits: opts.digits });
}

export async function verifyTotp(
  code: string,
  secret: Uint8Array<ArrayBuffer>,
  opts: { algorithm: HashAlgo; digits: Digits; period: Period; timestamp?: number; window?: number }
): Promise<{ valid: boolean; offset: number | null }> {
  const ts = opts.timestamp ?? Date.now();
  const currentCounter = BigInt(Math.floor(ts / (opts.period * 1000)));
  const windowSize = opts.window ?? 1;

  let result: { valid: boolean; offset: number | null } = { valid: false, offset: null };
  // タイミング攻撃耐性: 早期 return せず window 全件を走査し、
  // 各 OTP 比較も constant-time で行う。クライアント完結ツールで現実的脅威は低いが
  // 暗号ライブラリのベストプラクティスとして定数時間化する。
  for (let offset = -windowSize; offset <= windowSize; offset++) {
    const counter = currentCounter + BigInt(offset);
    const expected = await hotp(secret, counter, {
      algorithm: opts.algorithm,
      digits: opts.digits,
    });
    if (timingSafeEqual(expected, code) && !result.valid) {
      result = { valid: true, offset };
    }
  }

  return result;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function buildOtpauthUri(opts: {
  type: 'totp' | 'hotp';
  issuer: string;
  account: string;
  secretBase32: string;
  algorithm: HashAlgo;
  digits: Digits;
  period?: Period;
  counter?: bigint;
}): string {
  if (opts.issuer.includes(':')) {
    throw new Error(`issuer must not contain a colon: "${opts.issuer}"`);
  }

  const label = encodeURIComponent(`${opts.issuer}:${opts.account}`);
  const algorithmName = opts.algorithm.replace('-', '');

  const paramParts = [
    // secret は Base32 (A-Z, 2-7) なので素のままで URL safe だが、padding `=` を
    // 含む値が渡った場合に query 区切りと衝突するリスクを排除するため defensive に encode。
    `secret=${encodeURIComponent(opts.secretBase32)}`,
    `issuer=${encodeURIComponent(opts.issuer)}`,
    `algorithm=${algorithmName}`,
    `digits=${opts.digits}`,
  ];

  if (opts.type === 'totp') {
    paramParts.push(`period=${opts.period ?? 30}`);
  } else {
    paramParts.push(`counter=${opts.counter ?? 0n}`);
  }

  return `otpauth://${opts.type}/${label}?${paramParts.join('&')}`;
}

/** parseOtpauthUri の結果。UI の各欄にそのまま反映できる形にそろえる。 */
export type ParsedOtpauthUri = {
  type: 'totp' | 'hotp';
  issuer: string;
  account: string;
  /** 大文字化し、padding と空白を取り除いた Base32。 */
  secretBase32: string;
  algorithm: HashAlgo;
  digits: Digits;
  /** TOTP のときだけ入る。 */
  period?: Period;
  /** HOTP のときだけ入る。 */
  counter?: bigint;
};

const OTPAUTH_URI_PATTERN = /^otpauth:\/\/(totp|hotp)\/([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i;

/** 失敗時に null を返す decodeURIComponent（戻り値を使う形にして minifier に消させない。common.md 9.3）。 */
function safeDecodeURIComponent(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/**
 * otpauth:// URI（Google Authenticator の Key Uri Format）を読み、各設定値に分解する。
 * 本ツールが扱えない値（SHA-1/256/512 以外、6〜8 桁以外、30/60 秒以外）は黙って丸めず throw する。
 * 丸めると認証側とコードが一致しない原因を利用者が特定しづらいため。
 * 失敗時のメッセージはそのまま UI に出すので日本語で書く。
 */
export function parseOtpauthUri(input: string): ParsedOtpauthUri {
  const m = input.trim().match(OTPAUTH_URI_PATTERN);
  if (!m) {
    throw new Error('otpauth://totp/… または otpauth://hotp/… の形式で入力してください');
  }
  const type = m[1].toLowerCase() as 'totp' | 'hotp';

  const label = safeDecodeURIComponent(m[2]);
  if (label === null) throw new Error('ラベル部分の URL エンコードが不正です');
  // ラベルは「発行者:アカウント」または「アカウント」。コロンの後の空白は仕様上許される。
  const colon = label.indexOf(':');
  const labelIssuer = colon >= 0 ? label.slice(0, colon).trim() : '';
  const account = (colon >= 0 ? label.slice(colon + 1) : label).trim();

  // URLSearchParams は '+' を空白として読む。Key Uri Format の空白は %20 だが、
  // '+' で空白を表す実装もあるため、その解釈に合わせる。
  const params = new URLSearchParams(m[3] ?? '');

  const rawSecret = params.get('secret');
  if (!rawSecret) throw new Error('secret パラメータがありません');
  // 一部の発行元は小文字や 4 文字区切りの空白入りで出すので、正規化してから検証する。
  const secretBase32 = rawSecret.replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
  let secretBytes: Uint8Array;
  try {
    secretBytes = base32Decode(secretBase32);
  } catch {
    throw new Error('secret が有効な Base32 ではありません');
  }
  if (secretBytes.length === 0) throw new Error('secret パラメータがありません');

  // issuer パラメータがあればラベルの発行者より優先する（Key Uri Format の推奨）。
  const issuer = params.get('issuer')?.trim() || labelIssuer;
  if (issuer.includes(':')) throw new Error('発行者名にコロンは使用できません');

  const rawAlgorithm = (params.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
  const algorithmMap: Record<string, HashAlgo> = {
    SHA1: 'SHA-1',
    SHA256: 'SHA-256',
    SHA512: 'SHA-512',
  };
  const algorithm = algorithmMap[rawAlgorithm];
  if (!algorithm) {
    throw new Error(`algorithm=${rawAlgorithm} には対応していません（SHA1 / SHA256 / SHA512）`);
  }

  const rawDigits = params.get('digits') ?? '6';
  if (!/^[678]$/.test(rawDigits)) {
    throw new Error(`digits=${rawDigits} には対応していません（6 / 7 / 8）`);
  }
  const digits = Number(rawDigits) as Digits;

  if (type === 'totp') {
    const rawPeriod = params.get('period') ?? '30';
    if (rawPeriod !== '30' && rawPeriod !== '60') {
      throw new Error(`period=${rawPeriod} には対応していません（30 / 60）`);
    }
    return {
      type,
      issuer,
      account,
      secretBase32,
      algorithm,
      digits,
      period: Number(rawPeriod) as Period,
    };
  }

  // HOTP の counter は Key Uri Format で必須。0 で補うと認証側とずれても気付けないため throw する。
  const rawCounter = params.get('counter');
  if (rawCounter === null) throw new Error('HOTP の URI には counter パラメータが必要です');
  if (!/^\d+$/.test(rawCounter)) {
    throw new Error('counter は 0 以上の整数である必要があります');
  }
  return { type, issuer, account, secretBase32, algorithm, digits, counter: BigInt(rawCounter) };
}
