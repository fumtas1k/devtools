import { useState, useEffect, useRef } from 'react';
import { cx } from '@/utils/cx';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { InputField } from '@/components/ui/InputField';
import { OutputField } from '@/components/ui/OutputField';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { ClearButton } from '@/components/ui/ClearButton';
import { ActionButton } from '@/components/ui/ActionButton';
import { StatusIcon } from '@/components/ui/StatusIcon';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { useCodecWithMeta } from '@/hooks/useCodec';
import { convert } from '@/utils/config-converter';
import { detectConfigFormat } from '@/utils/config-converter/detect';
import { useTextFileInput } from '@/hooks/useTextFileInput';
import { TextFileButton } from '@/components/ui/TextFileButton';
import { TextFileDropZone } from '@/components/ui/TextFileDropZone';
import type { ConfigFormat } from '@/utils/config-converter';
import type { ValidationResult } from '@/utils/config-converter/schema-validator';
import { downloadText } from '@/utils/download';

const FORMAT_LABELS: Record<ConfigFormat, string> = {
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  dotenv: '.env',
};

const EXTENSIONS: Record<ConfigFormat, string> = {
  json: 'json',
  yaml: 'yaml',
  toml: 'toml',
  dotenv: 'env',
};

const MIMETYPES: Record<ConfigFormat, string> = {
  json: 'application/json',
  yaml: 'text/yaml',
  toml: 'application/toml',
  dotenv: 'text/plain',
};

const SAMPLE: Record<ConfigFormat, string> = {
  json: JSON.stringify(
    { server: { host: 'localhost', port: 8080 }, debug: true, tags: ['web', 'api'] },
    null,
    2
  ),
  yaml: `# サーバー設定\nserver:\n  host: localhost\n  port: 8080\ndebug: true\ntags:\n  - web\n  - api`,
  toml: `[server]\nhost = "localhost"\nport = 8080\n\ndebug = true\ntags = ["web", "api"]`,
  dotenv: `# アプリ設定\nSERVER_HOST=localhost\nSERVER_PORT=8080\nDEBUG=true`,
};

const FORMAT_OPTIONS: { value: ConfigFormat; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'toml', label: 'TOML' },
  { value: 'dotenv', label: '.env' },
];

// 設定ファイルの読み込み上限。設定ファイルとしては十分大きく、YAML 等の解析が重くならない範囲。
const MAX_FILE_BYTES = 1024 * 1024;

// useCodecWithMeta の initialMeta に安定参照を渡す。毎レンダー新規配列だと
// 空入力分岐・catch・reset() で setMeta が参照差により不要な再描画を起こすため。
const EMPTY_WARNINGS: string[] = [];

export function ConfigConverterTool() {
  const [from, setFrom] = useState<ConfigFormat>('json');
  const [to, setTo] = useState<ConfigFormat>('yaml');
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [schemaText, setSchemaText] = useState('');
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const executionId = useRef(0);

  const clearValidation = () => {
    executionId.current += 1;
    setValidationResult(null);
    setIsValidating(false);
  };

  const {
    input,
    setInput,
    output,
    error,
    isPending,
    reset,
    meta: warnings,
  } = useCodecWithMeta(
    (text) => {
      const result = convert(text, from, to);
      return { output: result.output, meta: result.warnings };
    },
    EMPTY_WARNINGS,
    [from, to]
  );

  // output / error 変化時に validationResult をリセットする（UI リセット目的、side-channel ではない）
  useEffect(() => {
    executionId.current += 1;
    setValidationResult(null);
    setIsValidating(false);
  }, [output, error]);

  const file = useTextFileInput({
    maxBytes: MAX_FILE_BYTES,
    onLoad: (text, loaded) => {
      clearValidation();
      setInput(text);
      const detected = detectConfigFormat(loaded.name);
      if (!detected || detected === from) return;
      setFrom(detected);
      // 変換元と変換先が同じになると整形になるので、変換先を元の変換元と入れ替える
      const swapped = detected === to;
      if (swapped) setTo(from);
      return `変換元を${FORMAT_LABELS[detected]}${
        swapped ? `、変換先を${FORMAT_LABELS[from]}` : ''
      }に切り替えました。`;
    },
  });

  const handleFromChange = (next: ConfigFormat) => {
    file.cancel();
    setFrom(next);
    // reset() が meta（warnings）を initialMeta（[]）にリセットする
    reset();
    clearValidation();
  };

  const handleToChange = (next: ConfigFormat) => {
    setTo(next);
    // to は deps に含まれるため、変更で transform が再走し meta（warnings）が更新される
    clearValidation();
  };

  const handleValidate = async () => {
    if (!output || !schemaText || isPending) return;
    const id = ++executionId.current;
    setIsValidating(true);
    setValidationResult(null);
    try {
      let data: unknown;
      try {
        data = JSON.parse(output);
      } catch {
        data = JSON.parse(convert(output, to, 'json').output);
      }
      let schema: unknown;
      try {
        schema = JSON.parse(schemaText);
      } catch {
        setValidationResult({
          valid: false,
          errors: [{ path: '/', message: 'スキーマが有効なJSONではありません' }],
          warnings: [],
        });
        return;
      }
      const { validateWithSchema } = await import('@/utils/config-converter/schema-validator');
      if (executionId.current !== id) return;
      const result = validateWithSchema(data, schema);
      if (executionId.current === id) setValidationResult(result);
    } catch (e) {
      if (executionId.current !== id) return;
      setValidationResult({
        valid: false,
        warnings: [],
        errors: [
          {
            path: '/',
            message:
              e instanceof Error && /[぀-龯　-〿]/.test(e.message)
                ? e.message
                : 'JSON Schema の解析に失敗しました',
          },
        ],
      });
    } finally {
      if (executionId.current === id) setIsValidating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <span className="caption text-muted min-w-10">変換元</span>
          <ToggleGroup
            options={FORMAT_OPTIONS}
            value={from}
            onChange={handleFromChange}
            ariaLabel="変換元フォーマット"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="caption text-muted min-w-10">変換先</span>
          <ToggleGroup
            options={FORMAT_OPTIONS}
            value={to}
            onChange={handleToChange}
            ariaLabel="変換先フォーマット"
          />
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start">
        <TextFileDropZone file={file} className="w-full md:flex-1 min-w-0">
          <InputField
            id="config-converter-input"
            label={from === to ? `${FORMAT_LABELS[from]} (整形)` : FORMAT_LABELS[from]}
            value={input}
            onChange={(value) => {
              file.cancel();
              clearValidation();
              setInput(value);
            }}
            multiline
            rows={16}
            error={file.error || error || undefined}
            hint="ファイルを開く・ドラッグ&ドロップでも入力できます（UTF-8、1 MB まで）。拡張子から変換元を切り替えます"
            // .env は名前そのもので使われ、accept で絞ると選べない OS があるため絞らない
            headerRight={<TextFileButton file={file} />}
            onSampleClick={() => {
              file.cancel();
              clearValidation();
              setInput(SAMPLE[from]);
            }}
            mono
            resize
          />
        </TextFileDropZone>
        <div className="w-full md:flex-1 min-w-0">
          <OutputField
            id="config-converter-output"
            label={FORMAT_LABELS[to]}
            value={output}
            rows={16}
            rightSlot={
              output ? (
                <DownloadButton
                  onClick={() => downloadText(output, `config.${EXTENSIONS[to]}`, MIMETYPES[to])}
                  label="ダウンロード"
                  variant="secondary"
                  disabled={isPending}
                />
              ) : undefined
            }
          />
        </div>
      </div>

      {warnings.length > 0 && (
        <NotificationBanner title="変換に関する警告">
          <ul className="m-0 pl-5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </NotificationBanner>
      )}

      <div>
        <button
          type="button"
          onClick={() => setSchemaOpen((o) => !o)}
          aria-expanded={schemaOpen}
          aria-controls="config-converter-schema-panel"
          className="flex items-center gap-1 caption text-link-plain btn-link-plain"
        >
          <span
            aria-hidden="true"
            className={cx(
              'inline-block transition-transform duration-200',
              schemaOpen && 'rotate-90'
            )}
          >
            ▶
          </span>
          JSON Schema で検証する
        </button>
        {schemaOpen && (
          <div id="config-converter-schema-panel" className="mt-3 space-y-3">
            <InputField
              id="config-converter-schema"
              label="JSON Schema (貼り付け)"
              value={schemaText}
              onChange={(value) => {
                clearValidation();
                setSchemaText(value);
              }}
              multiline
              rows={8}
              mono
              resize
              placeholder='{ "$schema": "...", "type": "object", ... }'
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (!output || !schemaText || isValidating || isPending) return;
                  handleValidate();
                }
              }}
            />
            <div className="flex items-center gap-3">
              <ActionButton
                onClick={handleValidate}
                disabled={!output || !schemaText || isValidating || isPending}
                loading={isValidating}
                variant="primary"
                aria-keyshortcuts="Meta+Enter Control+Enter"
              >
                {isValidating ? '検証中…' : '検証する'}
              </ActionButton>
              <kbd className="caption text-muted font-mono" aria-hidden="true">
                Cmd/Ctrl+Enter
              </kbd>
            </div>
            {validationResult && (
              <>
                <div
                  className={cx(
                    'rounded-lg p-3 border',
                    validationResult.valid ? 'alert-success' : 'alert-error'
                  )}
                >
                  {validationResult.valid ? (
                    <p className="caption text-default inline-flex items-center gap-1">
                      <span className="text-success">
                        <StatusIcon variant="success" />
                      </span>
                      スキーマ検証成功
                    </p>
                  ) : (
                    <ul className="caption text-error-text m-0 pl-5">
                      {validationResult.errors.map((e, i) => (
                        <li key={i}>
                          <strong>{e.path}</strong>: {e.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {validationResult.warnings.length > 0 && (
                  <NotificationBanner title="スキーマに関する警告">
                    <ul className="m-0 pl-5 break-all">
                      {validationResult.warnings.map((warning, i) => (
                        <li key={i}>
                          <strong>{warning.path}</strong>: {warning.message}
                        </li>
                      ))}
                    </ul>
                  </NotificationBanner>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <ClearButton
          onClick={() => {
            file.cancel();
            // reset() が meta（warnings）も initialMeta（[]）にリセットする
            reset();
            clearValidation();
            setSchemaText('');
          }}
        />
      </div>

      {/*
       * SR 用の常設 live region。可視ボックス（warnings / validationResult）は条件付き
       * マウントのままだが、live region 要素自体はページ読込時から常設し、中身（要約文言）
       * だけを後から変化させることで挿入が確実に読み上げられるようにする（issue #483）。
       * sr-only は margin:-1px / position:absolute でレイアウトに影響しない。
       * 文言は可視テキストの逐語複製ではなく要約（CopyButton / DummyText と同方式）。
       */}
      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="config-converter-warning-announcement"
      >
        {warnings.length > 0 ? `変換に関する警告が${warnings.length}件あります` : ''}
      </div>
      <div
        role="status"
        aria-live={validationResult && !validationResult.valid ? 'assertive' : 'polite'}
        className="sr-only"
        data-testid="config-converter-validation-announcement"
      >
        {validationResult
          ? `${
              validationResult.valid
                ? 'スキーマ検証に成功しました'
                : `スキーマ検証で${validationResult.errors.length}件のエラーが見つかりました`
            }${validationResult.warnings.length ? `。スキーマに関する警告が${validationResult.warnings.length}件あります` : ''}`
          : ''}
      </div>
    </div>
  );
}
