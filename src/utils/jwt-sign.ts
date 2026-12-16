/**
 * JWT（JWS Compact Serialization）の生成。
 *
 * 署名はすべてブラウザ内の Web Crypto API で行い、シークレット・秘密鍵を外部へ送らない。
 * 対応アルゴリズムは JWT デコーダーの署名検証（`jwt-verify.ts` の `ALG_MAP`）と同じ 9 種。
 */
import { bytesToBase64Url } from '@/utils/base64url';
import { pemBlockToBytes } from '@/utils/base64';
import { ALG_MAP } from '@/utils/jwt-verify';

export const JWT_SIGN_ALGS = [
  'HS256',
  'HS384',
  'HS512',
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'ES512',
] as const;

export type JwtSignAlg = (typeof JWT_SIGN_ALGS)[number];

export function isHmacAlg(alg: JwtSignAlg): boolean {
  return alg.startsWith('HS');
}

/** 入力欄ごとのエラー。UI は field で表示位置を決める。 */
export type JwtSignResult =
  | { ok: true; token: string; header: Record<string, unknown>; publicKeyPem?: string }
  | { ok: false; field: 'header' | 'payload' | 'key'; message: string };

export interface JwtSignParams {
  alg: JwtSignAlg;
  headerText: string;
  payloadText: string;
  /** HS* は UTF-8 のシークレット文字列、RS* / ES* は PKCS#8 秘密鍵 PEM */
  key: string;
}

/** JSON オブジェクト（配列・null 以外）として読めればそれを返し、読めなければ null を返す。 */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Header の alg を選択中のアルゴリズムで置き換え、alg を先頭に置く。 */
export function buildHeader(
  header: Record<string, unknown>,
  alg: JwtSignAlg
): Record<string, unknown> {
  const rest = { ...header };
  delete rest.alg;
  return { alg, ...rest };
}

function encodeJson(value: Record<string, unknown>): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function derToPem(der: ArrayBuffer, label: string): string {
  const bytes = new Uint8Array(der);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const lines = btoa(binary).match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

/**
 * RFC 7518 3.2 が求める HMAC 鍵の最小バイト数（ハッシュ出力長と同じ）。
 * 署名自体は短い鍵でもできるが、検証側のライブラリが拒否することがある
 */
export function minHmacKeyBytes(alg: JwtSignAlg): number {
  return Number(alg.slice(2)) / 8;
}

type KeyResult = { ok: true; key: CryptoKey } | { ok: false; message: string };

function curveHint(alg: JwtSignAlg): string {
  const params = ALG_MAP[alg];
  return params.name === 'ECDSA' ? `${alg} には ${params.namedCurve} の EC 秘密鍵が必要です` : '';
}

async function importSigningKey(alg: JwtSignAlg, keyText: string): Promise<KeyResult> {
  const params = ALG_MAP[alg];
  if (params.name === 'HMAC') {
    if (keyText === '') return { ok: false, message: 'シークレットを入力してください' };
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(keyText),
        { name: 'HMAC', hash: params.hash },
        false,
        ['sign']
      );
      return { ok: true, key };
    } catch {
      return { ok: false, message: 'このブラウザではシークレットを読み込めませんでした' };
    }
  }

  const trimmed = keyText.trim();
  if (trimmed === '') return { ok: false, message: '秘密鍵（PEM）を入力してください' };
  if (/-----BEGIN (RSA|EC) PRIVATE KEY-----/.test(trimmed)) {
    return {
      ok: false,
      message:
        'PKCS#1 / SEC1 形式の秘密鍵には未対応です。「-----BEGIN PRIVATE KEY-----」で始まる PKCS#8 形式に変換してください',
    };
  }
  if (trimmed.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----')) {
    return { ok: false, message: 'パスワード付きの秘密鍵には未対応です' };
  }

  let der: Uint8Array<ArrayBuffer>;
  try {
    der = pemBlockToBytes(trimmed, 'PRIVATE KEY');
  } catch {
    return {
      ok: false,
      message: '「-----BEGIN PRIVATE KEY-----」で始まる PKCS#8 形式の秘密鍵を入力してください',
    };
  }

  try {
    const algorithm =
      params.name === 'ECDSA'
        ? { name: 'ECDSA', namedCurve: params.namedCurve }
        : { name: params.name, hash: params.hash };
    // 公開鍵を導出するため extractable にする（鍵は画面内でのみ扱い、どこにも保存しない）
    const key = await crypto.subtle.importKey('pkcs8', der, algorithm, true, ['sign']);
    return { ok: true, key };
  } catch {
    const kind = params.name === 'ECDSA' ? 'EC' : 'RSA';
    const hint = curveHint(alg);
    return {
      ok: false,
      message: `${kind} の秘密鍵として読み込めませんでした${hint ? `（${hint}）` : ''}`,
    };
  }
}

/** 秘密鍵（RSA / EC）から対応する公開鍵 PEM（SPKI）を導出する。 */
async function derivePublicKeyPem(alg: JwtSignAlg, privateKey: CryptoKey): Promise<string> {
  const params = ALG_MAP[alg];
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  const publicJwk: JsonWebKey =
    jwk.kty === 'RSA'
      ? { kty: 'RSA', n: jwk.n, e: jwk.e }
      : { kty: 'EC', crv: jwk.crv, x: jwk.x, y: jwk.y };
  const algorithm =
    params.name === 'ECDSA'
      ? { name: 'ECDSA', namedCurve: params.namedCurve }
      : { name: params.name, hash: params.hash };
  const publicKey = await crypto.subtle.importKey('jwk', publicJwk, algorithm, true, ['verify']);
  return derToPem(await crypto.subtle.exportKey('spki', publicKey), 'PUBLIC KEY');
}

/**
 * Header・Payload の JSON とキーから JWT を生成する。
 * Header の `alg` は選択したアルゴリズムで置き換える（食い違った JWT を作らないため）。
 */
export async function signJwt({
  alg,
  headerText,
  payloadText,
  key,
}: JwtSignParams): Promise<JwtSignResult> {
  const headerInput = parseJsonObject(headerText);
  if (!headerInput) {
    return { ok: false, field: 'header', message: 'Header は JSON オブジェクトで入力してください' };
  }
  const payload = parseJsonObject(payloadText);
  if (!payload) {
    return {
      ok: false,
      field: 'payload',
      message: 'Payload は JSON オブジェクトで入力してください',
    };
  }

  const imported = await importSigningKey(alg, key);
  if (!imported.ok) return { ok: false, field: 'key', message: imported.message };

  const header = buildHeader(headerInput, alg);
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`;
  const params = ALG_MAP[alg];
  const signAlgorithm =
    params.name === 'ECDSA' ? { name: 'ECDSA', hash: params.hash } : { name: params.name };

  let token: string;
  try {
    // ECDSA の署名は Web Crypto が r || s（IEEE P1363）で返し、JWS（RFC 7518 3.4）の形式と一致する
    const signature = await crypto.subtle.sign(
      signAlgorithm,
      imported.key,
      new TextEncoder().encode(signingInput)
    );
    token = `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
  } catch {
    return { ok: false, field: 'key', message: '署名に失敗しました。キーを確認してください' };
  }

  // 公開鍵の表示は補助情報なので、導出に失敗してもトークンは返す
  let publicKeyPem: string | undefined;
  if (!isHmacAlg(alg)) {
    try {
      publicKeyPem = await derivePublicKeyPem(alg, imported.key);
    } catch {
      publicKeyPem = undefined;
    }
  }
  return { ok: true, token, header, publicKeyPem };
}

/** RS* / ES* 用の鍵ペアを生成し、秘密鍵を PKCS#8 PEM で返す。 */
export async function generatePrivateKeyPem(alg: JwtSignAlg): Promise<string> {
  const params = ALG_MAP[alg];
  if (params.name === 'HMAC') throw new Error('HS* は鍵ペアを使いません');
  const algorithm =
    params.name === 'ECDSA'
      ? { name: 'ECDSA', namedCurve: params.namedCurve }
      : {
          name: params.name,
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: params.hash,
        };
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return derToPem(await crypto.subtle.exportKey('pkcs8', pair.privateKey), 'PRIVATE KEY');
}

/** HS* 用のランダムなシークレット（ハッシュ長と同じバイト数を base64url で表した文字列）。 */
export function generateHmacSecret(alg: JwtSignAlg): string {
  const bytes = { HS256: 32, HS384: 48, HS512: 64 }[alg as 'HS256' | 'HS384' | 'HS512'] ?? 32;
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}
