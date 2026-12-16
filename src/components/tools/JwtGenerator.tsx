import { useEffect, useRef, useState } from 'react';
import { InputField } from '@/components/ui/InputField';
import { OutputField } from '@/components/ui/OutputField';
import { Select } from '@/components/ui/Select';
import { SampleButton } from '@/components/ui/SampleButton';
import { SampleInputGroup } from '@/components/ui/SampleInputGroup';
import { ClearButton } from '@/components/ui/ClearButton';
import {
  JWT_SIGN_ALGS,
  buildHeader,
  generateHmacSecret,
  generatePrivateKeyPem,
  isHmacAlg,
  minHmacKeyBytes,
  parseJsonObject,
  signJwt,
  type JwtSignAlg,
  type JwtSignResult,
} from '@/utils/jwt-sign';

const ALG_OPTIONS = JWT_SIGN_ALGS.map((alg) => ({
  value: alg,
  label: `${alg}（${alg.startsWith('HS') ? 'HMAC' : alg.startsWith('RS') ? 'RSA' : 'ECDSA'}）`,
}));

const SAMPLE_SECRET = 'your-256-bit-secret';

function formatHeader(alg: JwtSignAlg, header: Record<string, unknown> = { typ: 'JWT' }) {
  return JSON.stringify(buildHeader(header, alg), null, 2);
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

/**
 * 使える鍵の種類。変わったらキー欄をリセットする。
 * HMAC シークレットと RSA 秘密鍵はハッシュ長を問わず使えるが、EC 秘密鍵は曲線ごとに別の鍵になる。
 */
function keyFamily(alg: JwtSignAlg) {
  return alg.startsWith('ES') ? alg : alg.slice(0, 2);
}

export function JwtGeneratorTool() {
  const [alg, setAlg] = useState<JwtSignAlg>('HS256');
  const [headerText, setHeaderText] = useState(() => formatHeader('HS256'));
  const [payloadText, setPayloadText] = useState('');
  const [key, setKey] = useState('');
  const [result, setResult] = useState<JwtSignResult | null>(null);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [keyGenError, setKeyGenError] = useState<string>();
  // 鍵生成の連打・生成中のクリアやアルゴリズム変更で、古い生成結果をキー欄に入れないための世代番号
  const keyRequestRef = useRef(0);

  const isHmac = isHmacAlg(alg);
  const effectiveHeader = headerText.trim() === '' ? '{}' : headerText;
  const headerError =
    parseJsonObject(effectiveHeader) === null
      ? 'Header は JSON オブジェクトで入力してください'
      : undefined;
  const payloadError =
    payloadText.trim() !== '' && parseJsonObject(payloadText) === null
      ? 'Payload は JSON オブジェクトで入力してください'
      : undefined;
  const hasKey = isHmac ? key !== '' : key.trim() !== '';
  const canSign = !headerError && !payloadError && payloadText.trim() !== '' && hasKey;

  useEffect(() => {
    if (!canSign) {
      setResult(null);
      return;
    }
    let cancelled = false;
    signJwt({ alg, headerText: effectiveHeader, payloadText, key })
      .then((r) => {
        if (!cancelled) setResult(r);
      })
      .catch(() => {
        if (!cancelled) {
          setResult({
            ok: false,
            field: 'key',
            message: '署名に失敗しました。キーを確認してください',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [alg, effectiveHeader, payloadText, key, canSign]);

  const token = result?.ok ? result.token : '';
  const publicKeyPem = result?.ok ? (result.publicKeyPem ?? '') : '';
  const keyBytes = isHmac ? new TextEncoder().encode(key).length : 0;
  const minKeyBytes = isHmac ? minHmacKeyBytes(alg) : 0;
  const shortSecret = isHmac && key !== '' && keyBytes < minKeyBytes;
  const keyError =
    keyGenError ?? (result && !result.ok && result.field === 'key' ? result.message : undefined);

  const changeAlg = (next: JwtSignAlg) => {
    const header = parseJsonObject(effectiveHeader);
    if (header) setHeaderText(formatHeader(next, header));
    if (keyFamily(next) !== keyFamily(alg)) updateKey('');
    setAlg(next);
  };

  const generateKey = async (target: JwtSignAlg) => {
    const request = ++keyRequestRef.current;
    setKeyGenError(undefined);
    if (isHmacAlg(target)) {
      setKey(generateHmacSecret(target));
      setGeneratingKey(false);
      return;
    }
    setGeneratingKey(true);
    try {
      const pem = await generatePrivateKeyPem(target);
      if (request === keyRequestRef.current) setKey(pem);
    } catch {
      if (request === keyRequestRef.current) {
        setKeyGenError('このブラウザでは鍵ペアを生成できませんでした');
      }
    } finally {
      if (request === keyRequestRef.current) setGeneratingKey(false);
    }
  };

  const updateKey = (value: string) => {
    keyRequestRef.current++;
    setGeneratingKey(false);
    setKeyGenError(undefined);
    setKey(value);
  };

  const fillSample = async () => {
    const iat = nowSec();
    setHeaderText(formatHeader(alg));
    setPayloadText(
      JSON.stringify(
        {
          iss: 'https://auth.example.com',
          sub: '1234567890',
          aud: 'https://api.example.com',
          name: 'John Doe',
          iat,
          exp: iat + 60 * 60,
        },
        null,
        2
      )
    );
    if (isHmac) updateKey(SAMPLE_SECRET);
    else await generateKey(alg);
  };

  const setIatExp = () => {
    const payload = payloadText.trim() === '' ? {} : parseJsonObject(payloadText);
    if (!payload) return;
    const iat = nowSec();
    setPayloadText(JSON.stringify({ ...payload, iat, exp: iat + 60 * 60 }, null, 2));
  };

  const clear = () => {
    setAlg('HS256');
    setHeaderText(formatHeader('HS256'));
    setPayloadText('');
    updateKey('');
  };

  // エラーは各欄の role="alert" が読み上げるので、ここでは生成できたことだけを伝える。
  // alg は署名が済んだ結果の Header から取り、表示中のトークンと食い違わないようにする
  const announcement = result?.ok ? `${String(result.header.alg)} でJWTを生成しました。` : '';

  return (
    <div className="space-y-6">
      <div>
        <label htmlFor="jwt-gen-alg" className="body-emphasis text-default block mb-3">
          アルゴリズム
        </label>
        <Select<JwtSignAlg>
          id="jwt-gen-alg"
          options={ALG_OPTIONS}
          value={alg}
          onChange={changeAlg}
        />
      </div>

      <SampleInputGroup label="JWTの内容とキー">
        <InputField
          id="jwt-gen-header"
          label="Header（JSON）"
          value={headerText}
          onChange={setHeaderText}
          multiline
          rows={4}
          mono
          resize
          spellCheck={false}
          error={headerError}
          hint="alg は選択したアルゴリズムに置き換えます"
          onSampleClick={fillSample}
        />
        <InputField
          id="jwt-gen-payload"
          label="Payload（JSON）"
          value={payloadText}
          onChange={setPayloadText}
          placeholder={'{\n  "sub": "1234567890",\n  "name": "John Doe"\n}'}
          multiline
          rows={6}
          mono
          resize
          spellCheck={false}
          error={payloadError}
          hint="iat・exp などの日時は UNIX 時間（秒）の数値で指定します"
          headerRight={<SampleButton onClick={setIatExp}>iat・exp を設定（1時間）</SampleButton>}
        />
        <InputField
          id="jwt-gen-key"
          label={isHmac ? 'シークレットキー' : '秘密鍵 PEM（PKCS#8）'}
          value={key}
          onChange={updateKey}
          placeholder={
            isHmac
              ? 'your-secret-key'
              : '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----'
          }
          multiline
          rows={isHmac ? 2 : 6}
          mono
          resize
          autoComplete="off"
          spellCheck={false}
          busy={generatingKey}
          error={keyError}
          hint={
            isHmac
              ? shortSecret
                ? `${alg} では ${minKeyBytes} バイト以上のシークレットが必要です（RFC 7518）。今は ${keyBytes} バイトで、検証側で拒否されることがあります`
                : 'シークレットは UTF-8 の文字列として扱います'
              : 'キーはブラウザ内だけで使い、外部に送信しません'
          }
          headerRight={
            <SampleButton onClick={() => generateKey(alg)}>
              {isHmac ? 'ランダム生成' : '鍵ペアを生成'}
            </SampleButton>
          }
        />
      </SampleInputGroup>

      <span className="sr-only" role="status" data-testid="jwt-gen-announcement">
        {announcement}
      </span>

      <OutputField id="jwt-gen-output" label="生成されたJWT" value={token} rows={4} />

      {publicKeyPem && (
        <div className="space-y-2">
          <OutputField
            id="jwt-gen-public-key"
            label="公開鍵 PEM（検証用）"
            value={publicKeyPem}
            rows={6}
          />
          <p className="caption text-muted">
            <a href="/tools/jwt-decoder" className="text-link">
              JWTデコーダー
            </a>
            にJWTとこの公開鍵を貼ると署名を検証できます
          </p>
        </div>
      )}

      {(payloadText || key || alg !== 'HS256' || headerText !== formatHeader('HS256')) && (
        <div className="flex justify-end">
          <ClearButton onClick={clear} />
        </div>
      )}
    </div>
  );
}
