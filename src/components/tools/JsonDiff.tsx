import { useState } from 'react';
import { JsonDiffDocument } from './JsonDiffDocument';
import { ActionButton } from '@/components/ui/ActionButton';
import { SubmitShortcutHint } from '@/components/ui/SubmitShortcutHint';
import { SUBMIT_SHORTCUT_KEYS, onSubmitShortcut } from '@/utils/submitShortcut';
import { ClearButton } from '@/components/ui/ClearButton';
import { InputField } from '@/components/ui/InputField';
import { SampleButton } from '@/components/ui/SampleButton';
import { SampleInputGroup } from '@/components/ui/SampleInputGroup';
import { TextFileButton } from '@/components/ui/TextFileButton';
import { TextFileDropZone } from '@/components/ui/TextFileDropZone';
import { useTextFileInput } from '@/hooks/useTextFileInput';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import {
  compareJson,
  exportJsonDiff,
  MAX_JSON_DIFF_INPUT,
  type JsonChange,
} from '@/utils/json-diff';
import { downloadText } from '@/utils/download';

// 比較できるのは UTF-16 で MAX_JSON_DIFF_INPUT 単位まで。UTF-8 は 1 単位あたり最大 3 バイト
// （サロゲートペアは 2 単位で 4 バイト）で、読み込み時に除く BOM が 3 バイトなので、
// これを超えるファイルは必ず上限を超える。下回っても上限を超える場合は、比較時に compareJson がエラーを返す。
const MAX_FILE_BYTES = MAX_JSON_DIFF_INPUT * 3 + 3;

const LABELS: Record<JsonChange['kind'], string> = {
  added: '追加',
  removed: '削除',
  changed: '変更',
};

export function JsonDiff() {
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  const [result, setResult] = useState<ReturnType<typeof compareJson>>();
  const [downloadError, setDownloadError] = useState('');

  const beforeFile = useTextFileInput({
    maxBytes: MAX_FILE_BYTES,
    onLoad: (text) => {
      setBefore(text);
      setResult(undefined);
      setDownloadError('');
    },
  });
  const afterFile = useTextFileInput({
    maxBytes: MAX_FILE_BYTES,
    onLoad: (text) => {
      setAfter(text);
      setResult(undefined);
      setDownloadError('');
    },
  });

  function changeBefore(value: string) {
    beforeFile.cancel();
    setBefore(value);
    setResult(undefined);
    setDownloadError('');
  }

  function changeAfter(value: string) {
    afterFile.cancel();
    setAfter(value);
    setResult(undefined);
    setDownloadError('');
  }

  function fillSample() {
    beforeFile.cancel();
    afterFile.cancel();
    setBefore('{\n  "name": "demo",\n  "version": 1,\n  "preview": false\n}');
    setAfter('{\n  "name": "demo",\n  "version": 2,\n  "region": "jp"\n}');
    setResult(undefined);
    setDownloadError('');
  }

  function download() {
    // 比較した時点の入力で書き出す（比較後に編集すると result は消えるので、ここでは一致している）
    let exported: ReturnType<typeof exportJsonDiff>;
    try {
      exported = exportJsonDiff(before, after);
    } catch {
      // 文字列長やメモリの上限に当たったとき
      exported = {
        ok: false,
        error: '差分が大きすぎて保存できません。比較する範囲を絞ってください。',
      };
    }
    if (!exported.ok) {
      setDownloadError(exported.error);
      return;
    }
    setDownloadError('');
    downloadText(exported.json, 'diff.json', 'application/json');
  }

  const canCompare = before.trim() !== '' && after.trim() !== '';
  function compare() {
    setDownloadError('');
    setResult(compareJson(before, after));
  }
  const submitShortcut = onSubmitShortcut(compare, canCompare);

  function clear() {
    beforeFile.cancel();
    afterFile.cancel();
    setBefore('');
    setAfter('');
    setResult(undefined);
    setDownloadError('');
  }

  return (
    <div className="space-y-6">
      <SampleInputGroup label="比較するJSON">
        {/* 2 列にするのは、見出し行に「ファイルを開く」と「両方にサンプルを入力」が収まる幅（lg）から */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <TextFileDropZone file={beforeFile}>
            <InputField
              id="json-diff-before"
              onKeyDown={submitShortcut}
              label="変更前のJSON"
              value={before}
              onChange={changeBefore}
              stackHeaderOnMobile
              headerRight={
                <>
                  <TextFileButton
                    file={beforeFile}
                    accept=".json,application/json"
                    ariaLabel="変更前のファイルを開く"
                  />
                  <SampleButton onClick={fillSample}>両方にサンプルを入力</SampleButton>
                </>
              }
              error={beforeFile.error || (result?.ok === false ? result.beforeError : undefined)}
              multiline
              rows={8}
              resize
              mono
              autoComplete="off"
              spellCheck={false}
            />
          </TextFileDropZone>
          <TextFileDropZone file={afterFile}>
            <InputField
              id="json-diff-after"
              onKeyDown={submitShortcut}
              label="変更後のJSON"
              value={after}
              onChange={changeAfter}
              headerRight={
                <TextFileButton
                  file={afterFile}
                  accept=".json,application/json"
                  ariaLabel="変更後のファイルを開く"
                />
              }
              error={afterFile.error || (result?.ok === false ? result.afterError : undefined)}
              multiline
              rows={8}
              resize
              mono
              autoComplete="off"
              spellCheck={false}
            />
          </TextFileDropZone>
        </div>
      </SampleInputGroup>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          onClick={compare}
          disabled={!canCompare}
          variant="primary"
          aria-keyshortcuts={SUBMIT_SHORTCUT_KEYS}
        >
          比較する
        </ActionButton>
        <SubmitShortcutHint />
        <ClearButton onClick={clear} />
      </div>
      <p className="text-muted">
        入力は外部に送信せず、履歴も保存しません。オブジェクトのキー順と空白は無視し、配列は同じ位置の要素を比較します。JSON
        はファイルを開く・各欄へのドラッグ&ドロップでも入力できます（UTF-8）。
      </p>
      <section aria-labelledby="json-diff-heading" className="space-y-3">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
          <h2 id="json-diff-heading" className="text-lg font-bold text-default">
            比較結果
          </h2>
          <DownloadButton
            onClick={download}
            label="JSONダウンロード"
            variant="secondary"
            disabled={!result?.ok || result.total === 0}
          />
        </div>
        {downloadError && <ErrorMessage message={downloadError} />}
        <p role="status" className="text-default">
          {result?.ok
            ? result.total === 0
              ? '差分はありません。'
              : result.total > result.changes.length
                ? `差分 ${result.total} 件（変更点一覧は先頭 ${result.changes.length} 件）`
                : `差分 ${result.total} 件`
            : result?.ok === false
              ? '入力を修正してから再度比較してください。'
              : '2つのJSONを入力して比較してください。'}
        </p>
        {result?.ok && (
          <section className="space-y-2" aria-labelledby="json-diff-full">
            <h3 id="json-diff-full" className="body-emphasis">
              JSON全文
            </h3>
            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
              <JsonDiffDocument
                id="json-diff-full-before"
                side="before"
                text={before}
                ranges={result.beforeRanges}
              />
              <JsonDiffDocument
                id="json-diff-full-after"
                side="after"
                text={after}
                ranges={result.afterRanges}
              />
            </div>
          </section>
        )}
        {result?.ok && result.changes.length > 0 && (
          <details>
            <summary className="cursor-pointer text-link-plain">変更点一覧</summary>
            <ul className="mt-3 space-y-3">
              {result.changes.map(({ kind, path, before: previous, after: next }, index) => (
                <li
                  key={index}
                  className="min-w-0 overflow-hidden rounded-lg border border-default"
                >
                  <p className="flex flex-wrap items-baseline gap-x-3 border-b border-default bg-subtle px-3 py-2">
                    <strong>{LABELS[kind]}</strong>
                    <code className="min-w-0 wrap-anywhere font-mono">{path || 'ルート'}</code>
                  </p>
                  <dl>
                    {previous !== undefined && <DiffLine side="before" value={previous} />}
                    {next !== undefined && <DiffLine side="after" value={next} />}
                  </dl>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}

function DiffLine({ side, value }: { side: 'before' | 'after'; value: string }) {
  const before = side === 'before';
  return (
    <div
      className={`flex min-w-0 items-baseline gap-2 px-3 py-2 ${
        before ? 'bg-error-tint' : 'bg-success-tint'
      }`}
    >
      <dt
        className={`w-4 shrink-0 text-center font-mono ${before ? 'text-error-text' : 'text-success'}`}
      >
        <span aria-hidden="true">{before ? '−' : '+'}</span>
        <span className="sr-only">{before ? '変更前' : '変更後'}</span>
      </dt>
      <dd className="min-w-0">
        <code className="whitespace-pre-wrap wrap-anywhere font-mono">{value}</code>
      </dd>
    </div>
  );
}
