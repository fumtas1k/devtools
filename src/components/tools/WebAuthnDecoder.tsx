import { useRef, useState } from 'react';
import { ActionButton } from '@/components/ui/ActionButton';
import { SubmitShortcutHint } from '@/components/ui/SubmitShortcutHint';
import { SUBMIT_SHORTCUT_KEYS, onSubmitShortcut } from '@/utils/submitShortcut';
import { ClearButton } from '@/components/ui/ClearButton';
import { CopyButton } from '@/components/ui/CopyButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { InputField } from '@/components/ui/InputField';
import { SampleButton } from '@/components/ui/SampleButton';
import { SampleInputGroup } from '@/components/ui/SampleInputGroup';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { decodeClientData } from '@/utils/webauthnDecoder';
import {
  compareRpIdHash,
  decodeAttestationObject,
  decodeAuthenticatorData,
} from '@/utils/webauthnAuthenticatorData';
import { flagText, summarizeWebAuthn, summaryToText } from '@/utils/webauthnSummary';

const SAMPLE_ID = 'wMHCw8TFxsfIycrLzM3Ozw';

// 合成データ。credential ID・AAGUID・公開鍵の座標は実在しない固定のバイト列。
const SAMPLES = {
  registration: JSON.stringify(
    {
      id: SAMPLE_ID,
      rawId: SAMPLE_ID,
      type: 'public-key',
      response: {
        clientDataJSON:
          'eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIiwiY2hhbGxlbmdlIjoiYzNsdWRHaGxkR2xqTFdOb1lXeHNaVzVuWlMwd01USXpORFUyTnpnNVlXSSIsIm9yaWdpbiI6Imh0dHBzOi8vZXhhbXBsZS50ZXN0In0',
        attestationObject:
          'o2NmbXRkbm9uZWdhdHRTdG10oGhhdXRoRGF0YViUmyY_vLWJhTE3sz3cr6W8xUA0ZOrU2nZtD4GTSL-NRyxdAAAAAAARIjNEVWZ3iJmqu8zd7v8AEMDBwsPExcbHyMnKy8zNzs-lAQIDJiABIVggAQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAiWCBAQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVpbXF1eXw',
      },
    },
    null,
    2
  ),
  authentication: JSON.stringify(
    {
      id: SAMPLE_ID,
      rawId: SAMPLE_ID,
      type: 'public-key',
      response: {
        clientDataJSON:
          'eyJ0eXBlIjoid2ViYXV0aG4uZ2V0IiwiY2hhbGxlbmdlIjoiYzNsdWRHaGxkR2xqTFdOb1lXeHNaVzVuWlMwd01USXpORFUyTnpnNVlXSSIsIm9yaWdpbiI6Imh0dHBzOi8vZXhhbXBsZS50ZXN0In0',
        authenticatorData: 'myY_vLWJhTE3sz3cr6W8xUA0ZOrU2nZtD4GTSL-NRywdAAAAAQ',
      },
    },
    null,
    2
  ),
};

type Summary = ReturnType<typeof summarizeWebAuthn>;

export function WebAuthnDecoderTool() {
  const [input, setInput] = useState('');
  const [rpId, setRpId] = useState('');
  const [result, setResult] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const revision = useRef(0);
  function invalidate() {
    revision.current++;
    setResult(null);
    setError('');
  }
  function clear() {
    invalidate();
    setInput('');
    setRpId('');
  }
  function sample(kind: keyof typeof SAMPLES) {
    invalidate();
    setInput(SAMPLES[kind]);
    setRpId('example.test');
  }
  async function decode() {
    const current = ++revision.current;
    setResult(null);
    setError('');
    try {
      const client = decodeClientData(input);
      const parsed = JSON.parse(input) as { id?: unknown; response: Record<string, unknown> };
      const response = parsed.response;
      const field = client.type === 'webauthn.create' ? 'attestationObject' : 'authenticatorData';
      const encoded = response[field];
      if (typeof encoded !== 'string') throw new Error(`response.${field} が必要です。`);
      const auth =
        client.type === 'webauthn.create'
          ? decodeAttestationObject(encoded)
          : decodeAuthenticatorData(encoded);
      const match = rpId ? await compareRpIdHash(auth, rpId) : null;
      const responseId = typeof parsed.id === 'string' && parsed.id ? parsed.id : null;
      if (current === revision.current)
        setResult(summarizeWebAuthn({ client, auth, match, responseId }));
    } catch (cause) {
      if (current === revision.current)
        setError(cause instanceof Error ? cause.message : '解析できませんでした。');
    }
  }
  return (
    <div className="space-y-6">
      <NotificationBanner variant="info" title="ブラウザ内で解析します">
        <p>入力は送信・保存しません。署名、challenge、認証の正当性を検証するものではありません。</p>
      </NotificationBanner>
      <p className="text-body">
        origin はスキーム・ホスト・ポートを含むページの出所です。RP ID
        は認証対象のホスト名で、origin とは異なります。
      </p>
      <SampleInputGroup label="解析するレスポンスとRP ID">
        <InputField
          id="webauthn-response"
          onKeyDown={onSubmitShortcut(() => void decode())}
          label="レスポンス JSON（必須）"
          stackHeaderOnMobile
          headerRight={
            <div className="flex flex-wrap justify-end gap-x-3 gap-y-6">
              <SampleButton onClick={() => sample('registration')}>登録の合成サンプル</SampleButton>
              <SampleButton onClick={() => sample('authentication')}>
                認証の合成サンプル
              </SampleButton>
            </div>
          }
          value={input}
          onChange={(value) => {
            invalidate();
            setInput(value);
          }}
          multiline
          rows={10}
          mono
          resize
          autoComplete="off"
          hint="response 内の値をパディングなし base64url で指定してください。上限は 262,144 文字です。"
        />
        <InputField
          id="webauthn-rp-id"
          onKeyDown={onSubmitShortcut(() => void decode())}
          label="想定 RP ID（任意）"
          value={rpId}
          onChange={(value) => {
            invalidate();
            setRpId(value);
          }}
          autoComplete="off"
          hint="例: example.test（URL ではなくホスト名）"
        />
      </SampleInputGroup>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          variant="primary"
          onClick={() => void decode()}
          aria-keyshortcuts={SUBMIT_SHORTCUT_KEYS}
        >
          解析する
        </ActionButton>
        <SubmitShortcutHint />
        {(input || rpId || result || error) && (
          <ClearButton onClick={clear} focusAfterClearId="webauthn-response" />
        )}
      </div>
      {error && <ErrorMessage message={error} variant="block" />}
      {result && (
        <section aria-label="解析結果" className="rounded-lg border border-default p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-heading">解析結果</h2>
            <CopyButton text={() => summaryToText(result)} ariaLabel="解析結果をコピー" />
          </div>
          <dl className="space-y-2 break-all">
            {result.rows.map((row) => (
              <div key={row.label}>
                <dt className="body-emphasis">{row.label}</dt>
                <dd>
                  {row.tone ? (
                    <StatusBadge tone={row.tone} className="caption leading-none">
                      {row.value}
                    </StatusBadge>
                  ) : (
                    row.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <h3 className="body-emphasis">フラグ</h3>
          <ul className="space-y-2">
            {result.flags.map((flag) => (
              <li key={flag.name}>{flagText(flag)}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
