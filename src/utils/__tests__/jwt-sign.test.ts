import { verify as nodeVerify } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  JWT_SIGN_ALGS,
  buildHeader,
  generateHmacSecret,
  generatePrivateKeyPem,
  minHmacKeyBytes,
  parseJsonObject,
  signJwt,
  type JwtSignAlg,
} from '@/utils/jwt-sign';
import { parseJwt } from '@/utils/jwt';
import { verifySignature } from '@/utils/jwt-verify';

// jwt.io のサンプル（HS256, シークレット "your-256-bit-secret"）
const JWT_IO_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
  '.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ' +
  '.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

const HEADER = '{"alg":"HS256","typ":"JWT"}';
const PAYLOAD = '{"sub":"1234567890","name":"John Doe","iat":1516239022}';

async function verify(token: string, key: string) {
  const parsed = parseJwt(token);
  if (!parsed) throw new Error('parse failed');
  return verifySignature(parsed.rawHeader, parsed.rawPayload, parsed.signature, parsed.header, key);
}

describe('parseJsonObject', () => {
  it('オブジェクトだけを受け付ける', () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('[1]')).toBeNull();
    expect(parseJsonObject('null')).toBeNull();
    expect(parseJsonObject('"a"')).toBeNull();
    expect(parseJsonObject('{')).toBeNull();
  });
});

describe('buildHeader', () => {
  it('alg を選択値で置き換えて先頭に置く', () => {
    expect(Object.entries(buildHeader({ typ: 'JWT', alg: 'none', kid: 'k1' }, 'RS256'))).toEqual([
      ['alg', 'RS256'],
      ['typ', 'JWT'],
      ['kid', 'k1'],
    ]);
  });
});

describe('signJwt', () => {
  it('jwt.io のサンプルと同じトークンを生成する（既知の値）', async () => {
    const result = await signJwt({
      alg: 'HS256',
      headerText: HEADER,
      payloadText: PAYLOAD,
      key: 'your-256-bit-secret',
    });
    expect(result).toMatchObject({ ok: true, token: JWT_IO_TOKEN });
  });

  it('シークレットが違えば別の署名になる（陽性対照）', async () => {
    const result = await signJwt({
      alg: 'HS256',
      headerText: HEADER,
      payloadText: PAYLOAD,
      key: 'other-secret',
    });
    expect(result.ok && result.token).not.toBe(JWT_IO_TOKEN);
  });

  it('Header の alg が選択と違っても選択したアルゴリズムで署名する', async () => {
    const result = await signJwt({
      alg: 'HS512',
      headerText: '{"alg":"none","typ":"JWT"}',
      payloadText: PAYLOAD,
      key: 'secret',
    });
    if (!result.ok) throw new Error(result.message);
    expect(parseJwt(result.token)?.header.alg).toBe('HS512');
    expect(await verify(result.token, 'secret')).toBe('valid');
  });

  it.each(JWT_SIGN_ALGS.filter((a) => a.startsWith('RS') || a.startsWith('ES')))(
    '%s: 生成した鍵で署名し、導出した公開鍵で検証できる',
    async (alg) => {
      const key = await generatePrivateKeyPem(alg);
      expect(key).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
      const result = await signJwt({ alg, headerText: HEADER, payloadText: PAYLOAD, key });
      if (!result.ok) throw new Error(result.message);
      expect(result.publicKeyPem).toMatch(/^-----BEGIN PUBLIC KEY-----\n/);
      expect(await verify(result.token, result.publicKeyPem!)).toBe('valid');

      // 陽性対照: 別の鍵ペアの公開鍵では検証に失敗する
      const other = await signJwt({
        alg,
        headerText: HEADER,
        payloadText: PAYLOAD,
        key: await generatePrivateKeyPem(alg),
      });
      if (!other.ok) throw new Error(other.message);
      expect(await verify(result.token, other.publicKeyPem!)).toBe('invalid');
    },
    30_000
  );

  it.each([
    ['ES256', 'sha256', 64],
    ['ES384', 'sha384', 96],
    ['ES512', 'sha512', 132],
  ] as const)(
    '%s: 署名は DER ではなく r||s（RFC 7518 3.4）で、Web Crypto 以外の実装でも検証できる',
    async (alg, hash, length) => {
      const result = await signJwt({
        alg,
        headerText: HEADER,
        payloadText: PAYLOAD,
        key: await generatePrivateKeyPem(alg),
      });
      if (!result.ok) throw new Error(result.message);
      const [h, p, sig] = result.token.split('.');
      const signature = Buffer.from(sig, 'base64url');
      expect(signature.length).toBe(length);
      const data = Buffer.from(`${h}.${p}`);
      const key = { key: result.publicKeyPem!, dsaEncoding: 'ieee-p1363' as const };
      expect(nodeVerify(hash, data, key, signature)).toBe(true);
      // 陽性対照: DER 形式として読ませると検証に失敗する
      expect(
        nodeVerify(hash, data, { key: result.publicKeyPem!, dsaEncoding: 'der' }, signature)
      ).toBe(false);
    },
    30_000
  );

  it('minHmacKeyBytes はハッシュ長と同じバイト数を返す', () => {
    expect(minHmacKeyBytes('HS256')).toBe(32);
    expect(minHmacKeyBytes('HS384')).toBe(48);
    expect(minHmacKeyBytes('HS512')).toBe(64);
  });

  it.each(['HS256', 'HS384', 'HS512'] as JwtSignAlg[])(
    '%s: ランダムなシークレットで署名・検証できる',
    async (alg) => {
      const key = generateHmacSecret(alg);
      const result = await signJwt({ alg, headerText: HEADER, payloadText: PAYLOAD, key });
      if (!result.ok) throw new Error(result.message);
      expect(result.publicKeyPem).toBeUndefined();
      expect(await verify(result.token, key)).toBe('valid');
    }
  );

  it('入力エラーを欄ごとに返す', async () => {
    const base = { alg: 'HS256' as const, headerText: HEADER, payloadText: PAYLOAD, key: 's' };
    expect(await signJwt({ ...base, headerText: '[]' })).toMatchObject({
      ok: false,
      field: 'header',
    });
    expect(await signJwt({ ...base, payloadText: '{' })).toMatchObject({
      ok: false,
      field: 'payload',
    });
    expect(await signJwt({ ...base, key: '' })).toMatchObject({ ok: false, field: 'key' });
  });

  it('PKCS#1 / 暗号化 / 不正な PEM / 曲線違いの秘密鍵を説明付きで拒否する', async () => {
    const base = { headerText: HEADER, payloadText: PAYLOAD };
    const pkcs1 = await signJwt({
      ...base,
      alg: 'RS256',
      key: '-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----',
    });
    expect(pkcs1).toMatchObject({ ok: false, field: 'key' });
    expect(!pkcs1.ok && pkcs1.message).toContain('PKCS#8');

    const encrypted = await signJwt({
      ...base,
      alg: 'RS256',
      key: '-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----',
    });
    expect(!encrypted.ok && encrypted.message).toContain('パスワード付き');

    expect(await signJwt({ ...base, alg: 'ES256', key: 'not a pem' })).toMatchObject({
      ok: false,
      field: 'key',
    });

    const p384 = await generatePrivateKeyPem('ES384');
    const mismatch = await signJwt({ ...base, alg: 'ES256', key: p384 });
    expect(!mismatch.ok && mismatch.message).toContain('P-256');

    const rsaForEs = await signJwt({
      ...base,
      alg: 'ES256',
      key: await generatePrivateKeyPem('RS256'),
    });
    expect(rsaForEs).toMatchObject({ ok: false, field: 'key' });
  }, 30_000);
});
