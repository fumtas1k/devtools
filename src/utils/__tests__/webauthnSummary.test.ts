import { describe, expect, it } from 'vitest';
import type { AuthenticatorDataSummary } from '../webauthnAuthenticatorData';
import {
  describePublicKey,
  formatAaguid,
  summarizeWebAuthn,
  summaryToText,
  toBase64Url,
} from '../webauthnSummary';

const flags = { up: true, uv: false, be: true, bs: false };
const auth: AuthenticatorDataSummary = {
  rpIdHash: Uint8Array.from({ length: 32 }, () => 0xab),
  flags,
  signCount: 7,
};
const credential = {
  aaguid: Uint8Array.from({ length: 16 }, (_, index) => index),
  credentialId: Uint8Array.of(0xfb, 0xff),
  publicKey: { kty: 2, alg: -7, crv: 1 },
};

function value(rows: { label: string; value: string }[], label: string) {
  return rows.find((row) => row.label === label)?.value;
}

describe('WebAuthn 解析結果の整形', () => {
  it('AAGUID を UUID 表記にし、すべて 0 なら注記する', () => {
    expect(formatAaguid(credential.aaguid)).toBe('00010203-0405-0607-0809-0a0b0c0d0e0f');
    expect(formatAaguid(new Uint8Array(16))).toBe(
      '00000000-0000-0000-0000-000000000000（すべて 0・認証器の種類は不明）'
    );
  });

  it('credential ID を URL-safe・パディングなしの base64url にする', () => {
    expect(toBase64Url(Uint8Array.of(0xfb, 0xff))).toBe('-_8');
  });

  it('COSE の方式を名前と番号で示し、未登録や欠落も表示する', () => {
    expect(describePublicKey(credential)).toBe('ES256（COSE -7）・EC2・P-256');
    expect(describePublicKey({ ...credential, publicKey: { kty: 3, alg: -257, crv: null } })).toBe(
      'RS256（COSE -257）・RSA'
    );
    expect(describePublicKey({ ...credential, publicKey: { kty: 9, alg: -999, crv: 99 } })).toBe(
      '未登録のアルゴリズム（COSE -999）・kty 9・crv 99'
    );
    expect(
      describePublicKey({ ...credential, publicKey: { kty: null, alg: null, crv: null } })
    ).toBe('アルゴリズム不明（alg がないか整数以外）');
  });

  it('登録レスポンスでは fmt・credential ID・AAGUID・公開鍵の方式を並べる', () => {
    const { rows } = summarizeWebAuthn({
      client: { type: 'webauthn.create', origin: 'https://example.test', challenge: 'c2' },
      auth: { ...auth, fmt: 'packed', attestedCredential: credential },
      match: true,
      responseId: 'ignored',
    });
    expect(value(rows, 'challenge（base64url）')).toBe('c2');
    expect(value(rows, 'attestation の fmt')).toBe('packed');
    expect(value(rows, 'credential ID（base64url）')).toBe('-_8');
    expect(value(rows, 'AAGUID')).toBe('00010203-0405-0607-0809-0a0b0c0d0e0f');
    expect(value(rows, '公開鍵の方式')).toBe('ES256（COSE -7）・EC2・P-256');
    expect(rows.find((row) => row.label === 'RP ID 照合')).toEqual({
      label: 'RP ID 照合',
      value: '一致',
      tone: 'success',
    });
    expect(value(rows, 'credential ID（レスポンスの id）')).toBeUndefined();
  });

  it('認証レスポンスではレスポンスの id を示し、fmt の行を出さない', () => {
    const { rows } = summarizeWebAuthn({
      client: { type: 'webauthn.get', origin: 'https://example.test' },
      auth,
      match: false,
      responseId: 'abc',
    });
    expect(value(rows, 'credential ID（レスポンスの id）')).toBe('abc');
    expect(value(rows, 'challenge（base64url）')).toBe('含まれていません');
    expect(value(rows, 'attestation の fmt')).toBeUndefined();
    expect(value(rows, 'AAGUID')).toBeUndefined();
    expect(rows.find((row) => row.label === 'RP ID 照合')?.tone).toBe('error');
  });

  it('照合しなければ未実施とし、コピー用テキストを 1 行 1 項目にする', () => {
    const summary = summarizeWebAuthn({
      client: { type: 'webauthn.get', origin: 'https://example.test' },
      auth,
      match: null,
    });
    const rp = summary.rows.find((row) => row.label === 'RP ID 照合');
    expect(rp).toEqual({ label: 'RP ID 照合', value: '未実施' });
    expect(summaryToText(summary).split('\n')).toEqual([
      'type: webauthn.get',
      'origin: https://example.test',
      'challenge（base64url）: 含まれていません',
      `rpIdHash（16 進数）: ${'ab'.repeat(32)}`,
      'RP ID 照合: 未実施',
      'signCount: 7',
      'UP（ユーザーの存在）: あり',
      'UV（ユーザー検証）: なし',
      'BE（バックアップ可能）: あり',
      'BS（バックアップ済み）: なし',
    ]);
  });
});
