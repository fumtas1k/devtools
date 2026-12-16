// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import * as jwtSign from '@/utils/jwt-sign';
import { JwtGeneratorTool } from '@/components/tools/JwtGenerator';
import { parseJwt } from '@/utils/jwt';
import { verifySignature } from '@/utils/jwt-verify';

vi.mock('@/utils/jwt-sign', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/jwt-sign')>();
  return { ...actual, generatePrivateKeyPem: vi.fn(actual.generatePrivateKeyPem) };
});

afterEach(() => {
  cleanup();
  vi.mocked(jwtSign.generatePrivateKeyPem).mockClear();
});

const pemField = () => screen.getByLabelText('秘密鍵 PEM（PKCS#8）') as HTMLTextAreaElement;
const secretField = () => screen.getByLabelText('シークレットキー') as HTMLTextAreaElement;

const output = () => screen.getByLabelText('生成されたJWT') as HTMLTextAreaElement;
const header = () => screen.getByLabelText('Header（JSON）') as HTMLTextAreaElement;
const payload = () => screen.getByLabelText('Payload（JSON）') as HTMLTextAreaElement;

async function verifyOutput(key: string) {
  const parsed = parseJwt(output().value);
  if (!parsed) throw new Error('parse failed');
  return verifySignature(parsed.rawHeader, parsed.rawPayload, parsed.signature, parsed.header, key);
}

describe('JwtGeneratorTool', () => {
  it('Payload とシークレットを入れると HS256 の JWT を生成する', async () => {
    render(<JwtGeneratorTool />);
    expect(output().value).toBe('');
    fireEvent.change(payload(), { target: { value: '{"sub":"u1"}' } });
    fireEvent.change(screen.getByLabelText('シークレットキー'), { target: { value: 'secret' } });
    await waitFor(() => expect(output().value).not.toBe(''));
    expect(parseJwt(output().value)?.payload).toEqual({ sub: 'u1' });
    expect(await verifyOutput('secret')).toBe('valid');
    expect(screen.getByTestId('jwt-gen-announcement').textContent).toContain(
      'HS256 でJWTを生成しました'
    );
  });

  it('不正な Payload はエラーにしてトークンを出さない', async () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('シークレットキー'), { target: { value: 'secret' } });
    fireEvent.change(payload(), { target: { value: '[1, 2]' } });
    expect(screen.getByRole('alert').textContent).toContain('Payload は JSON オブジェクト');
    expect(output().value).toBe('');
  });

  it('アルゴリズム変更で Header の alg を書き換え、鍵の種類が変わればキーを空にする', async () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('シークレットキー'), { target: { value: 'secret' } });
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'HS512' } });
    expect(JSON.parse(header().value).alg).toBe('HS512');
    expect((screen.getByLabelText('シークレットキー') as HTMLTextAreaElement).value).toBe('secret');

    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'ES256' } });
    expect(JSON.parse(header().value)).toEqual({ alg: 'ES256', typ: 'JWT' });
    expect((screen.getByLabelText('秘密鍵 PEM（PKCS#8）') as HTMLTextAreaElement).value).toBe('');
  });

  it('ES256 のサンプルで鍵ペアを生成し、表示した公開鍵で検証できる', async () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'ES256' } });
    fireEvent.click(screen.getByRole('button', { name: 'サンプルを入力' }));
    await waitFor(() => expect(output().value).not.toBe(''));
    const publicKey = (screen.getByLabelText('公開鍵 PEM（検証用）') as HTMLTextAreaElement).value;
    expect(publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    expect(await verifyOutput(publicKey)).toBe('valid');
    expect(parseJwt(output().value)?.payload).toMatchObject({
      iss: 'https://auth.example.com',
      sub: '1234567890',
      aud: 'https://api.example.com',
    });
  });

  it('ES の曲線が変わると秘密鍵を空にする', async () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'ES256' } });
    fireEvent.change(pemField(), { target: { value: 'dummy' } });
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'ES384' } });
    expect(pemField().value).toBe('');
  });

  it('鍵ペアの生成中にクリアすると、生成結果をキー欄に入れない', async () => {
    let resolve: (pem: string) => void = () => {};
    vi.mocked(jwtSign.generatePrivateKeyPem).mockImplementationOnce(
      () => new Promise<string>((r) => (resolve = r))
    );
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'RS256' } });
    fireEvent.click(screen.getByRole('button', { name: '鍵ペアを生成' }));
    fireEvent.click(screen.getByRole('button', { name: 'クリア' }));
    resolve('-----BEGIN PRIVATE KEY-----\nstale\n-----END PRIVATE KEY-----');
    await new Promise((r) => setTimeout(r, 0));
    expect(secretField().value).toBe('');
  });

  it('鍵ペアの生成に失敗するとエラーを表示する', async () => {
    vi.mocked(jwtSign.generatePrivateKeyPem).mockRejectedValueOnce(new Error('unsupported'));
    render(<JwtGeneratorTool />);
    fireEvent.change(screen.getByLabelText('アルゴリズム'), { target: { value: 'ES256' } });
    fireEvent.click(screen.getByRole('button', { name: '鍵ペアを生成' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('鍵ペアを生成できませんでした')
    );
    expect(pemField().value).toBe('');
  });

  it('HS のシークレットがハッシュ長より短いとヒントで注意する', async () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(payload(), { target: { value: '{"sub":"u1"}' } });
    fireEvent.change(secretField(), { target: { value: 'a'.repeat(31) } });
    expect(screen.getByText(/32 バイト以上のシークレットが必要です/).textContent).toContain(
      '今は 31 バイト'
    );
    // 注意だけで署名は続ける
    await waitFor(() => expect(output().value).not.toBe(''));

    fireEvent.change(secretField(), { target: { value: 'a'.repeat(32) } });
    expect(screen.queryByText(/バイト以上のシークレットが必要です/)).toBeNull();
  });

  it('iat・exp を設定すると既存のクレームを残して 1 時間の有効期限を入れる', () => {
    render(<JwtGeneratorTool />);
    fireEvent.change(payload(), { target: { value: '{"sub":"u1"}' } });
    fireEvent.click(screen.getByRole('button', { name: 'iat・exp を設定（1時間）' }));
    const value = JSON.parse(payload().value);
    expect(value.sub).toBe('u1');
    expect(value.exp - value.iat).toBe(3600);
  });
});
