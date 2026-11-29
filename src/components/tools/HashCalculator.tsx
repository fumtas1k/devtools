import { useRef, useState } from 'react';
import { ActionButton } from '@/components/ui/ActionButton';
import { ClearButton } from '@/components/ui/ClearButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { FileInputButton } from '@/components/ui/FileInputButton';
import { InputField } from '@/components/ui/InputField';
import { CopyButton } from '@/components/ui/CopyButton';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import {
  SHA2_ALGORITHMS,
  LEGACY_HASH_ALGORITHMS,
  hashBytes,
  hashFile,
  type HashAlgorithm,
  type HashResults,
} from '@/utils/hash-calculator';

type Mode = 'text' | 'file';
const options: { value: Mode; label: string }[] = [
  { value: 'text', label: 'テキスト' },
  { value: 'file', label: 'ファイル' },
];

function HashRows({
  algorithms,
  result,
}: {
  algorithms: readonly HashAlgorithm[];
  result: HashResults;
}) {
  return (
    <dl>
      {algorithms.map((algorithm) => (
        <div
          key={algorithm}
          className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-b border-default py-3 last:border-b-0"
        >
          <dt className="body-emphasis">{algorithm}</dt>
          <dd
            className="col-span-2 col-start-1 row-start-2 font-mono wrap-anywhere"
            data-testid={`hash-${algorithm}`}
          >
            {result[algorithm]}
          </dd>
          <dd className="col-start-2 row-start-1">
            <CopyButton text={result[algorithm]} ariaLabel={`${algorithm}をコピー`} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HashCalculator() {
  const [mode, setMode] = useState<Mode>('text');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<HashResults | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const pending = useRef<AbortController | null>(null);

  function invalidate() {
    pending.current?.abort();
    setResult(null);
    setError('');
  }

  function clear() {
    invalidate();
    setText('');
    setFile(null);
  }

  function editText(value: string) {
    invalidate();
    setText(value);
  }

  async function calculate() {
    if (pending.current || (mode === 'file' && !file)) return;
    invalidate();
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setRunning(true);
    try {
      if (mode === 'text' && text.length > 1_000_000) {
        throw new RangeError('テキストが長すぎます。短くするか、ファイルで入力してください。');
      }
      const digest =
        mode === 'file' && file
          ? await hashFile(file, signal)
          : await hashBytes(new TextEncoder().encode(text), signal);
      if (!signal.aborted) setResult(digest);
    } catch (cause) {
      if (!signal.aborted) {
        setError(
          cause instanceof RangeError
            ? cause.message
            : 'ハッシュを計算できませんでした。もう一度お試しください。'
        );
      }
    } finally {
      pending.current = null;
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <ToggleGroup
        value={mode}
        options={options}
        ariaLabel="入力形式"
        onChange={(next) => {
          if (next !== mode) {
            clear();
            setMode(next);
          }
        }}
      />
      {mode === 'text' ? (
        <InputField
          id="hash-text"
          label="テキスト"
          value={text}
          multiline
          rows={4}
          onChange={editText}
          onSampleClick={() => editText('abc')}
          autoComplete="off"
          spellCheck={false}
          hint="UTF-8で計算します。空白・改行は削除しません。空の入力も計算できます。"
        />
      ) : (
        <div className="space-y-3">
          <p className="body-emphasis">ファイル（32 MiB以下）</p>
          <FileInputButton
            onChange={(event) => {
              const next = event.currentTarget.files?.[0];
              if (!next) return;
              invalidate();
              setFile(next);
              event.currentTarget.value = '';
            }}
          >
            ファイルを選択
          </FileInputButton>
          {file && <p className="wrap-anywhere">{file.name}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          variant="primary"
          loading={running}
          disabled={mode === 'file' && !file}
          onClick={() => {
            void calculate();
          }}
        >
          {running ? '計算中…' : 'ハッシュを生成'}
        </ActionButton>
        <ClearButton onClick={clear} />
      </div>
      {error && <ErrorMessage message={error} />}
      <p role="status" className="sr-only">
        {result ? '5種類のハッシュを生成しました。' : ''}
      </p>
      {result && (
        <section aria-labelledby="hash-results-title" className="space-y-3">
          <h2 id="hash-results-title" className="body-emphasis">
            計算結果（16進数）
          </h2>
          <HashRows algorithms={SHA2_ALGORITHMS} result={result} />
          <section
            aria-labelledby="hash-legacy-title"
            aria-describedby="hash-legacy-notice"
            className="rounded-lg bg-subtle p-4"
          >
            <h3 id="hash-legacy-title" className="body-emphasis">
              互換用
            </h3>
            <p id="hash-legacy-notice" className="text-muted">
              SHA-1とMD5は旧チェックサムとの照合専用です。署名や改ざん検知には使わないでください。
            </p>
            <HashRows algorithms={LEGACY_HASH_ALGORITHMS} result={result} />
          </section>
        </section>
      )}
    </div>
  );
}
