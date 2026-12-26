import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  compareRpIdHash,
  decodeAttestationObject,
  decodeAuthenticatorData,
} from '../webauthnAuthenticatorData';

function encoded(bytes: number[] | Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function authenticator(flags = 0x1d): number[] {
  const hash = createHash('sha256').update('example.test').digest();
  return [...hash, flags, 0, 0, 1, 2];
}

const AAGUID = Array.from({ length: 16 }, (_, index) => index * 17);
// 合成 COSE_Key: {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: <1 byte>, -3: <1 byte>}
const EC2_KEY = [0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x41, 0x01, 0x22, 0x41, 0x02];

function withCredential(key = EC2_KEY): number[] {
  return [...authenticator(0x5d), ...AAGUID, 0, 3, 0xc0, 0xc1, 0xc2, ...key];
}

function attestation(data: number[]): number[] {
  // 合成 CBOR map: {fmt: 'none', authData: <bytes>, attStmt: {}}
  return [
    0xa3,
    0x63,
    0x66,
    0x6d,
    0x74,
    0x64,
    0x6e,
    0x6f,
    0x6e,
    0x65,
    0x68,
    ...new TextEncoder().encode('authData'),
    0x58,
    data.length,
    ...data,
    0x67,
    ...new TextEncoder().encode('attStmt'),
    0xa0,
  ];
}

describe('authenticatorData の受動的な読み取り', () => {
  it('合成認証データからフラグとカウンタを読む', () => {
    const result = decodeAuthenticatorData(encoded(authenticator()));
    expect(result.flags).toEqual({ up: true, uv: true, be: true, bs: true });
    expect(result.signCount).toBe(258);
    expect(decodeAuthenticatorData(encoded(authenticator(0))).flags).toEqual({
      up: false,
      uv: false,
      be: false,
      bs: false,
    });
  });

  it('合成 attestationObject の fmt と authData を読む', () => {
    expect(decodeAttestationObject(encoded(attestation(authenticator())))).toEqual({
      ...decodeAuthenticatorData(encoded(authenticator())),
      fmt: 'none',
    });
  });

  it('AT フラグのある authData から AAGUID・credential ID・COSE の方式を読む', () => {
    const result = decodeAttestationObject(encoded(attestation(withCredential())));
    expect(result.flags).toEqual({ up: true, uv: true, be: true, bs: true });
    expect(Array.from(result.attestedCredential!.aaguid)).toEqual(AAGUID);
    expect(Array.from(result.attestedCredential!.credentialId)).toEqual([0xc0, 0xc1, 0xc2]);
    expect(result.attestedCredential!.publicKey).toEqual({ kty: 2, alg: -7, crv: 1 });
    // RSA（kty 3, alg -257）。crv は持たない。
    const rsa = [0xa3, 0x01, 0x03, 0x03, 0x39, 0x01, 0x00, 0x20, 0x41, 0x00];
    expect(
      decodeAuthenticatorData(encoded(withCredential(rsa))).attestedCredential!.publicKey
    ).toEqual({ kty: 3, alg: -257, crv: null });
  });

  it('AT フラグがなければ attestedCredentialData を読まない', () => {
    expect(decodeAuthenticatorData(encoded(authenticator())).attestedCredential).toBeUndefined();
  });

  it('fmt がなければ null、文字列以外や重複は拒否する（陽性対照）', () => {
    const authData = [0x68, ...new TextEncoder().encode('authData'), 0x58, 37, ...authenticator()];
    const fmt = [0x63, ...new TextEncoder().encode('fmt')];
    expect(decodeAttestationObject(encoded([0xa1, ...authData])).fmt).toBeNull();
    expect(() => decodeAttestationObject(encoded([0xa2, ...authData, ...fmt, 0x01]))).toThrow(
      'fmt'
    );
    expect(() =>
      decodeAttestationObject(encoded([0xa3, ...authData, ...fmt, 0x60, ...fmt, 0x60]))
    ).toThrow('fmt');
  });

  it('壊れた attestedCredentialData を拒否する（陽性対照）', () => {
    const full = withCredential();
    // ヘッダー 18 バイトに届かない
    expect(() => decodeAuthenticatorData(encoded(full.slice(0, 37 + 17)))).toThrow('短すぎ');
    // credential ID の長さ 0、残りより長い
    const zero = [...full];
    zero[54] = 0;
    expect(() => decodeAuthenticatorData(encoded(zero))).toThrow('credential ID');
    const long = [...full];
    long[53] = 0xff;
    expect(() => decodeAuthenticatorData(encoded(long))).toThrow('credential ID');
    // 上限 1023 を超える（残りのバイト数は足りている）
    const over = [
      ...authenticator(0x5d),
      ...AAGUID,
      0x04,
      0x00,
      ...Array(1024).fill(1),
      ...EC2_KEY,
    ];
    expect(() => decodeAuthenticatorData(encoded(over))).toThrow('credential ID');
    const max = [...authenticator(0x5d), ...AAGUID, 0x03, 0xff, ...Array(1023).fill(1), ...EC2_KEY];
    expect(decodeAuthenticatorData(encoded(max)).attestedCredential!.credentialId).toHaveLength(
      1023
    );
    // 公開鍵がない、map ではない、キーの重複
    expect(() => decodeAuthenticatorData(encoded(full.slice(0, 37 + 18 + 3)))).toThrow(
      'credentialPublicKey'
    );
    expect(() => decodeAuthenticatorData(encoded(withCredential([0x01])))).toThrow('map');
    expect(() =>
      decodeAuthenticatorData(encoded(withCredential([0xa2, 0x03, 0x26, 0x03, 0x26])))
    ).toThrow('重複');
    expect(() => decodeAuthenticatorData(encoded(withCredential([0xa1, 0x03])))).toThrow();
  });

  it('RP ID の hash 一致と不一致を区別する', async () => {
    const data = decodeAuthenticatorData(encoded(authenticator()));
    await expect(compareRpIdHash(data, 'example.test')).resolves.toBe(true);
    await expect(compareRpIdHash(data, 'other.test')).resolves.toBe(false);
    await expect(compareRpIdHash(data, 'https://example.test')).rejects.toThrow('RP ID');
  });

  it('国際化ドメインを ASCII ホスト名として比較する', async () => {
    const hash = createHash('sha256').update('xn--r8jz45g.xn--zckzah').digest();
    const data = decodeAuthenticatorData(encoded([...hash, 0, 0, 0, 0, 0]));
    await expect(compareRpIdHash(data, '例え.テスト')).resolves.toBe(true);
  });

  it('短いバイナリ、不正な base64url と上限超過を拒否する（陽性対照）', () => {
    expect(() => decodeAuthenticatorData(encoded(authenticator().slice(0, 36)))).toThrow('短すぎ');
    expect(() => decodeAuthenticatorData('!')).toThrow('base64url');
    expect(() => decodeAuthenticatorData('A'.repeat(262_145))).toThrow('上限');
  });

  it('切断、欠落、重複、末尾データを含む CBOR を拒否する（陽性対照）', () => {
    const data = attestation(authenticator());
    expect(() => decodeAttestationObject(encoded(data.slice(0, -1)))).toThrow();
    expect(() => decodeAttestationObject(encoded([0xa0]))).toThrow();
    expect(() => decodeAttestationObject(encoded([...data, 0]))).toThrow();
    const key = [0x68, ...new TextEncoder().encode('authData'), 0x58, 37, ...authenticator()];
    expect(() => decodeAttestationObject(encoded([0xa2, ...key, ...key]))).toThrow('authData');
  });

  it('深すぎる CBOR を拒否する（陽性対照）', () => {
    const nested = [0xa1, 0x61, 0x78, ...Array(18).fill(0x81), 0xf6];
    expect(() => decodeAttestationObject(encoded(nested))).toThrow('深すぎ');
  });
});
