import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { InputField } from '@/components/ui/InputField';
import { OutputField } from '@/components/ui/OutputField';
import { ClearButton } from '@/components/ui/ClearButton';
import { FileInputButton } from '@/components/ui/FileInputButton';
import { ActionButton } from '@/components/ui/ActionButton';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import {
  bytesToBase64,
  bytesToDataUri,
  decodeBase64Input,
  detectFileType,
  encodeBase64,
  extensionFor,
  type BinaryDecodeResult,
} from '@/utils/base64';
import { downloadBytes } from '@/utils/download';
import { formatBytes } from '@/utils/format';
import { useCodecWithMeta } from '@/hooks/useCodec';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';

type Mode = 'encode' | 'decode';
type Format = 'standard' | 'urlsafe';
type OutputKind = 'base64' | 'datauri';

const SAMPLE_ENCODE = 'Hello, DevTools! 🎉\nこんにちは世界';
const SAMPLE_DECODE_STANDARD = 'SGVsbG8sIERldlRvb2xzISDwn46JCuOBk+OCk+OBq+OBoeOBr+S4lueVjA==';
const SAMPLE_DECODE_URLSAFE = 'SGVsbG8sIERldlRvb2xzISDwn46JCuOBk-OCk-OBq-OBoeOBr-S4lueVjA';

/** エンコードで読み込めるファイルの上限。Base64 は約 1.33 倍になり、出力欄の描画が重くなるため。 */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** 上限の表示。formatBytes は小数 1 桁に丸めるため、上限をわずかに超えたときも区別できるよう固定で書く */
const MAX_FILE_LABEL = '5 MB（5,242,880 バイト）';
/** 16 進表示するバイト数の上限。全体は「ファイルに保存」で確かめる。 */
const HEX_DUMP_LIMIT = 4096;
/** テキスト入力を Data URI にするときのメディアタイプ */
const TEXT_MIME = 'text/plain;charset=utf-8';
const INPUT_ID = 'base64-input';
const REMOVE_FILE_ID = 'base64-remove-file';

interface LoadedFile {
  name: string;
  size: number;
  mime: string;
  bytes: Uint8Array;
}

function ImagePreview({ bytes, mime }: { bytes: Uint8Array; mime: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(new Blob([bytes.slice()], { type: mime }));
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [bytes, mime]);

  if (!url) return null;
  return (
    <img
      src={url}
      alt="デコードした画像のプレビュー"
      className="mt-3 max-h-64 max-w-full rounded-lg border border-default"
    />
  );
}

export function Base64CodecTool() {
  const [mode, setMode] = useState<Mode>('encode');
  const [format, setFormat] = useState<Format>('standard');
  const [outputKind, setOutputKind] = useState<OutputKind>('base64');
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  // 読み込み中に別のファイルを選んだ・クリアした場合に、古い読み込み結果を捨てるための世代番号
  const fileRequest = useRef(0);
  // 入力欄とファイル表示が入れ替わるとフォーカス中の要素が消えるため、次に移す先を控える
  const pendingFocus = useRef<string | null>(null);

  useEffect(() => {
    if (!pendingFocus.current) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [file]);

  const urlSafe = format === 'urlsafe';
  const dataUri = mode === 'encode' && outputKind === 'datauri';

  const {
    input,
    setInput,
    output: textOutput,
    error,
    isPending,
    reset,
    meta: binary,
  } = useCodecWithMeta<BinaryDecodeResult | null>(
    (text) =>
      mode === 'encode'
        ? {
            output: dataUri
              ? bytesToDataUri(new TextEncoder().encode(text), TEXT_MIME)
              : encodeBase64(text, urlSafe),
            meta: null,
          }
        : decodeBase64Input(text, urlSafe, HEX_DUMP_LIMIT),
    null,
    [mode, urlSafe, dataUri]
  );

  const fileOutput = useMemo(() => {
    if (!file) return '';
    return dataUri ? bytesToDataUri(file.bytes, file.mime) : bytesToBase64(file.bytes, urlSafe);
  }, [file, dataUri, urlSafe]);

  const output = file ? fileOutput : textOutput;

  const clearFile = () => {
    fileRequest.current += 1;
    if (file) pendingFocus.current = INPUT_ID;
    setFile(null);
    setFileError('');
    setFileLoading(false);
  };

  const clearAll = () => {
    clearFile();
    reset();
  };

  const handleModeChange = (next: Mode) => {
    setMode(next);
    clearAll();
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files?.[0];
    // 同じファイルを選び直しても change が発火するように空にする
    event.currentTarget.value = '';
    if (!picked) return;
    const request = ++fileRequest.current;
    setFileError('');
    // 失敗しても読み込み済みのファイルは残す
    if (picked.size > MAX_FILE_BYTES) {
      setFileError(
        `${MAX_FILE_LABEL} を超えるファイルは読み込めません（選択: ${picked.size.toLocaleString('ja-JP')} バイト）`
      );
      return;
    }
    setFileLoading(true);
    try {
      const bytes = new Uint8Array(await picked.arrayBuffer());
      if (request !== fileRequest.current) return;
      reset();
      if (!file) pendingFocus.current = REMOVE_FILE_ID;
      setFile({
        name: picked.name,
        size: picked.size,
        mime: picked.type || detectFileType(bytes)?.mime || 'application/octet-stream',
        bytes,
      });
    } catch {
      if (request !== fileRequest.current) return;
      setFileError('ファイルを読み込めませんでした。もう一度お試しください。');
    } finally {
      if (request === fileRequest.current) setFileLoading(false);
    }
  };

  const sampleValue =
    mode === 'encode'
      ? SAMPLE_ENCODE
      : format === 'urlsafe'
        ? SAMPLE_DECODE_URLSAFE
        : SAMPLE_DECODE_STANDARD;

  const showBinary = mode === 'decode' && binary !== null && output !== '';
  const binaryMime = binary?.detected?.mime ?? binary?.declaredMime ?? null;
  const binaryLabel = binary?.detected?.label ?? binary?.declaredMime ?? '形式不明';

  const fileButton = (
    <FileInputButton onChange={handleFileChange} disabled={fileLoading}>
      {file ? '別のファイルを選択' : 'ファイルを選択'}
    </FileInputButton>
  );

  return (
    <div className="space-y-6">
      {/* モード切替 */}
      <ToggleGroup
        options={[
          { value: 'encode', label: 'エンコード' },
          { value: 'decode', label: 'デコード' },
        ]}
        value={mode}
        onChange={handleModeChange}
        ariaLabel="変換モード"
      />

      <div className="space-y-3">
        {/* 形式切替 */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-3">
            <span className="caption text-muted">形式:</span>
            <ToggleGroup
              options={[
                { value: 'standard', label: '標準' },
                { value: 'urlsafe', label: 'URL-safe' },
              ]}
              value={format}
              onChange={setFormat}
              ariaLabel="Base64 形式"
            />
          </div>
          {mode === 'encode' && (
            <div className="flex items-center gap-3">
              <span className="caption text-muted">出力:</span>
              <ToggleGroup
                options={[
                  { value: 'base64', label: 'Base64' },
                  { value: 'datauri', label: 'Data URI' },
                ]}
                value={outputKind}
                onChange={setOutputKind}
                ariaLabel="出力の形式"
              />
            </div>
          )}
        </div>
        {dataUri && urlSafe && (
          <p className="caption text-muted">Data URI は標準 Base64 で出力します。</p>
        )}
      </div>

      {/* 入力・出力（横並び） */}
      <div className="flex flex-col md:flex-row gap-4 items-start">
        <div className="w-full md:flex-1 min-w-0">
          {mode === 'encode' && file ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-h-9">
                <p className="body-emphasis text-default">入力（ファイル）</p>
                <div className="flex flex-wrap items-center gap-2">
                  {fileButton}
                  <ActionButton id={REMOVE_FILE_ID} variant="secondary" onClick={clearFile}>
                    ファイルを外す
                  </ActionButton>
                </div>
              </div>
              <dl className="rounded-lg border border-default bg-subtle p-4 space-y-1">
                <div className="flex gap-2">
                  <dt className="text-muted shrink-0">ファイル名</dt>
                  <dd className="wrap-anywhere">{file.name}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted shrink-0">サイズ</dt>
                  <dd>{formatBytes(file.size)}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted shrink-0">種類</dt>
                  <dd className="wrap-anywhere">{file.mime}</dd>
                </div>
              </dl>
              {fileError && <ErrorMessage message={fileError} />}
            </div>
          ) : (
            <>
              <InputField
                id={INPUT_ID}
                label="入力"
                value={input}
                onChange={setInput}
                placeholder={
                  mode === 'encode'
                    ? 'エンコードするテキストを入力'
                    : 'Base64 文字列または Data URI を入力'
                }
                multiline
                rows={12}
                error={error || undefined}
                onSampleClick={() => setInput(sampleValue)}
                headerRight={mode === 'encode' ? fileButton : undefined}
                stackHeaderOnMobile={mode === 'encode'}
                hint={
                  mode === 'encode'
                    ? `ファイル（${MAX_FILE_LABEL}以下）も選べます。ファイルはブラウザ内で読み込み、送信しません。`
                    : undefined
                }
                mono={mode === 'decode'}
                resize
              />
              {fileError && <ErrorMessage message={fileError} />}
            </>
          )}
        </div>

        <div className="w-full md:flex-1 min-w-0">
          <OutputField
            id="base64-output"
            label={showBinary ? '出力（16 進）' : '出力'}
            value={output}
            rows={12}
            mono={mode === 'encode' || showBinary}
            ariaLabel={showBinary ? '変換結果（16 進）' : '変換結果'}
            rightSlot={
              showBinary && binary ? (
                <DownloadButton
                  variant="secondary"
                  label="ファイルに保存"
                  disabled={isPending}
                  onClick={() =>
                    downloadBytes(
                      binary.bytes,
                      `decoded.${extensionFor(binary.detected, binary.declaredMime)}`
                    )
                  }
                />
              ) : undefined
            }
          />
          {showBinary && binary && (
            <div className="mt-3 space-y-1">
              <p className="caption text-muted wrap-anywhere">
                テキストではないデータです（{binaryLabel}・{formatBytes(binary.bytes.length)}）。
              </p>
              {binary.truncated && (
                <p className="caption text-muted">
                  先頭 {HEX_DUMP_LIMIT.toLocaleString('ja-JP')}{' '}
                  バイトだけ表示しています。全体は「ファイルに保存」で確かめられます。
                </p>
              )}
              {binary.detected?.previewable && binaryMime && (
                <ImagePreview bytes={binary.bytes} mime={binaryMime} />
              )}
            </div>
          )}
        </div>
      </div>

      {/* アクション */}
      <div className="flex justify-end">
        <ClearButton onClick={clearAll} />
      </div>
    </div>
  );
}
