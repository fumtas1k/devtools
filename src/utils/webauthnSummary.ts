// 解析結果を画面表示とコピー用テキストの両方で使う行に整える。値の正当性は判断しない。
import type { AttestedCredential, AuthenticatorDataSummary } from './webauthnAuthenticatorData';
import type { ClientDataSummary } from './webauthnDecoder';

export interface SummaryRow {
  label: string;
  value: string;
  /** 一致・不一致などの状態を StatusBadge で示す行。 */
  tone?: 'success' | 'error';
}

export interface SummaryFlag {
  name: string;
  description: string;
  value: boolean;
}

export interface WebAuthnSummaryInput {
  client: ClientDataSummary;
  auth: AuthenticatorDataSummary & { fmt?: string | null };
  /** RP ID の hash 照合結果。未指定なら null。 */
  match: boolean | null;
  /** レスポンス JSON の最上位 id（認証レスポンスの credential ID の確認用）。 */
  responseId?: string | null;
}

// IANA COSE Algorithms のうち WebAuthn でよく使われるもの。
const COSE_ALGORITHMS: Record<number, string> = {
  [-7]: 'ES256',
  [-8]: 'EdDSA',
  [-9]: 'ESP256',
  [-19]: 'Ed25519',
  [-35]: 'ES384',
  [-36]: 'ES512',
  [-37]: 'PS256',
  [-38]: 'PS384',
  [-39]: 'PS512',
  [-47]: 'ES256K',
  [-257]: 'RS256',
  [-258]: 'RS384',
  [-259]: 'RS512',
  [-65535]: 'RS1',
};

const COSE_KEY_TYPES: Record<number, string> = { 1: 'OKP', 2: 'EC2', 3: 'RSA' };

const COSE_CURVES: Record<number, string> = {
  1: 'P-256',
  2: 'P-384',
  3: 'P-521',
  6: 'Ed25519',
  7: 'Ed448',
  8: 'secp256k1',
};

const FLAGS = [
  ['up', 'UP', 'ユーザーの存在'],
  ['uv', 'UV', 'ユーザー検証'],
  ['be', 'BE', 'バックアップ可能'],
  ['bs', 'BS', 'バックアップ済み'],
] as const;

const MISSING = '含まれていません';

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** 16 バイトの AAGUID を UUID 表記にする。すべて 0 なら注記を付ける。 */
export function formatAaguid(aaguid: Uint8Array): string {
  const value = hex(aaguid).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return aaguid.every((byte) => byte === 0) ? `${value}（すべて 0・認証器の種類は不明）` : value;
}

/** COSE の alg・kty・crv を「ES256（COSE -7）・EC2・P-256」の形にする。 */
export function describePublicKey({ publicKey }: AttestedCredential): string {
  const { alg, kty, crv } = publicKey;
  const parts = [
    alg === null
      ? 'アルゴリズム不明（alg がないか整数以外）'
      : `${COSE_ALGORITHMS[alg] ?? '未登録のアルゴリズム'}（COSE ${alg}）`,
  ];
  if (kty !== null) parts.push(COSE_KEY_TYPES[kty] ?? `kty ${kty}`);
  if (crv !== null) parts.push(COSE_CURVES[crv] ?? `crv ${crv}`);
  return parts.join('・');
}

export function summarizeWebAuthn({ client, auth, match, responseId }: WebAuthnSummaryInput): {
  rows: SummaryRow[];
  flags: SummaryFlag[];
} {
  const registration = client.type === 'webauthn.create';
  const rows: SummaryRow[] = [
    { label: 'type', value: client.type },
    { label: 'origin', value: client.origin },
    { label: 'challenge（base64url）', value: client.challenge ?? MISSING },
  ];
  if (registration) rows.push({ label: 'attestation の fmt', value: auth.fmt ?? MISSING });
  rows.push(
    { label: 'rpIdHash（16 進数）', value: hex(auth.rpIdHash) },
    match === null
      ? { label: 'RP ID 照合', value: '未実施' }
      : {
          label: 'RP ID 照合',
          value: match ? '一致' : '不一致',
          tone: match ? 'success' : 'error',
        },
    { label: 'signCount', value: String(auth.signCount) }
  );
  const credential = auth.attestedCredential;
  if (credential) {
    rows.push(
      { label: 'credential ID（base64url）', value: toBase64Url(credential.credentialId) },
      { label: 'AAGUID', value: formatAaguid(credential.aaguid) },
      { label: '公開鍵の方式', value: describePublicKey(credential) }
    );
  } else if (responseId) {
    rows.push({ label: 'credential ID（レスポンスの id）', value: responseId });
  }
  const flags = FLAGS.map(([key, name, description]) => ({
    name,
    description,
    value: auth.flags[key],
  }));
  return { rows, flags };
}

export function flagText(flag: SummaryFlag): string {
  return `${flag.name}（${flag.description}）: ${flag.value ? 'あり' : 'なし'}`;
}

/** コピー用のプレーンテキスト。1 行 1 項目。 */
export function summaryToText(summary: { rows: SummaryRow[]; flags: SummaryFlag[] }): string {
  return [
    ...summary.rows.map((row) => `${row.label}: ${row.value}`),
    ...summary.flags.map(flagText),
  ].join('\n');
}
