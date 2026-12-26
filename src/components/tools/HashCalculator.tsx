import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '@/components/ui/ActionButton';
import { SubmitShortcutHint } from '@/components/ui/SubmitShortcutHint';
import { SUBMIT_SHORTCUT_KEYS, onSubmitShortcut } from '@/utils/submitShortcut';
import { ClearButton } from '@/components/ui/ClearButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { FileInputButton } from '@/components/ui/FileInputButton';
import { InputField } from '@/components/ui/InputField';
import { CopyButton } from '@/components/ui/CopyButton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { StatusIcon } from '@/components/ui/StatusIcon';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { cx } from '@/utils/cx';
import {
  SHA2_ALGORITHMS,
  LEGACY_HASH_ALGORITHMS,
  HASH_HEX_LENGTHS,
  hashBytes,
  hashFile,
  parseExpectedHash,
  type ExpectedHash,
  type HashAlgorithm,
  type HashResults,
} from '@/utils/hash-calculator';

type Mode = 'text' | 'file';
const options: { value: Mode; label: string }[] = [
  { value: 'text', label: 'テキスト' },
  { value: 'file', label: 'ファイル' },
];

type Verdict = { algorithm: HashAlgorithm; matched: boolean } | null;

const LENGTH_GUIDE = (['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const)
  .map((algorithm) => `${algorithm}は${HASH_HEX_LENGTHS[algorithm]}桁`)
  .join('、');

function VerdictBox({ verdict, mode }: { verdict: NonNullable<Verdict>; mode: Mode }) {
  const legacy = (LEGACY_HASH_ALGORITHMS as readonly HashAlgorithm[]).includes(verdict.algorithm);
  return (
    <div className={cx('rounded-lg border p-4', verdict.matched ? 'alert-success' : 'alert-error')}>
      <p
        className={cx(
          'body-emphasis inline-flex items-center gap-2',
          verdict.matched ? 'text-success' : 'text-error-text'
        )}
      >
        <StatusIcon variant={verdict.matched ? 'success' : 'error'} size={20} />
        {verdict.matched
          ? `${verdict.algorithm}の計算結果と一致しました。`
          : `${verdict.algorithm}の計算結果と一致しません。`}
      </p>
      {!verdict.matched && (
        <p className="caption mt-1">
          {mode === 'text'
            ? '入力が配布元のものと同じか確かめてください。テキストは末尾の改行や空白の有無でも値が変わります。'
            : 'ファイルが配布元のものと同じか確かめてください。'}
        </p>
      )}
      {verdict.matched && legacy && (
        <p className="caption mt-1">
          SHA-1とMD5は同じ値になるデータを意図的に作れるため、改ざんがないことの確認にはSHA-256以上の値を使ってください。
        </p>
      )}
    </div>
  );
}

/** 照合前の案内。入力のたびに変わるため live region には入れない。 */
function ExpectedGuide({ expected }: { expected: ExpectedHash }) {
  if (expected.kind === 'unknown-length') {
    return (
      <p className="caption text-muted">
        {`${expected.length}桁の値は照合できません。${LENGTH_GUIDE}です。`}
      </p>
    );
  }
  if (expected.kind === 'ok') {
    return (
      <p className="caption text-muted">
        {`${expected.algorithm}の値として照合します。ハッシュを生成すると結果を表示します。`}
      </p>
    );
  }
  return null;
}

function HashRows({
  algorithms,
  result,
  verdict,
}: {
  algorithms: readonly HashAlgorithm[];
  result: HashResults;
  verdict: Verdict;
}) {
  return (
    <dl>
      {algorithms.map((algorithm) => (
        <div
          key={algorithm}
          className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-b border-default py-3 last:border-b-0"
        >
          <dt className="body-emphasis flex flex-wrap items-center gap-2">
            {algorithm}
            {verdict?.algorithm === algorithm && (
              <StatusBadge
                tone={verdict.matched ? 'success' : 'error'}
                className="caption leading-none"
              >
                {verdict.matched ? '一致' : '不一致'}
              </StatusBadge>
            )}
          </dt>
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
  const [expectedInput, setExpectedInput] = useState('');
  // 手入力の途中（32桁でMD5、40桁でSHA-1とみなされる時点）で判定を出して読み上げないよう、
  // 入力が止まってから照合する。
  const [settledInput, setSettledInput] = useState('');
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

  useEffect(() => {
    const timer = setTimeout(() => setSettledInput(expectedInput), 400);
    return () => clearTimeout(timer);
  }, [expectedInput]);

  const expected = parseExpectedHash(settledInput);
  const verdict: Verdict =
    result && expected.kind === 'ok'
      ? { algorithm: expected.algorithm, matched: result[expected.algorithm] === expected.hex }
      : null;

  function editText(value: string) {
    invalidate();
    setText(value);
  }

  // 入力欄からの Cmd/Ctrl+Enter。実行中・ファイル未選択の判定は calculate 自身が持つ
  const submitShortcut = onSubmitShortcut(() => void calculate());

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
          // 期待するハッシュ値は入力形式によらないので、切り替えても残す。
          if (next !== mode) {
            clear();
            setMode(next);
          }
        }}
      />
      {mode === 'text' ? (
        <InputField
          id="hash-text"
          onKeyDown={submitShortcut}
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
      <div className="space-y-3">
        <InputField
          id="hash-expected"
          onKeyDown={submitShortcut}
          label="期待するハッシュ値（任意）"
          value={expectedInput}
          onChange={setExpectedInput}
          mono
          autoComplete="off"
          spellCheck={false}
          error={
            expected.kind === 'invalid'
              ? '16進数（0〜9、a〜f）以外の文字が含まれています。ファイル名などを除き、ハッシュ値だけを貼り付けてください。'
              : undefined
          }
          hint="配布元が公開している値を貼り付けると、桁数から方式を判断して照合します。大文字・小文字と空白は無視します。"
        />
        <div role="status" aria-atomic="true">
          {verdict && <VerdictBox verdict={verdict} mode={mode} />}
        </div>
        {!verdict && <ExpectedGuide expected={expected} />}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          variant="primary"
          loading={running}
          disabled={mode === 'file' && !file}
          onClick={() => {
            void calculate();
          }}
          aria-keyshortcuts={SUBMIT_SHORTCUT_KEYS}
        >
          {running ? '計算中…' : 'ハッシュを生成'}
        </ActionButton>
        <SubmitShortcutHint />
        <ClearButton
          onClick={() => {
            clear();
            setExpectedInput('');
            setSettledInput('');
          }}
        />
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
          <HashRows algorithms={SHA2_ALGORITHMS} result={result} verdict={verdict} />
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
            <HashRows algorithms={LEGACY_HASH_ALGORITHMS} result={result} verdict={verdict} />
          </section>
        </section>
      )}
    </div>
  );
}
