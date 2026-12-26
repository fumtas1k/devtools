import { useState } from 'react';
import { ulid } from 'ulidx';
import { CopyButton } from '@/components/ui/CopyButton';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { CountInput } from '@/components/ui/CountInput';
import { ClearButton } from '@/components/ui/ClearButton';
import { ResultTable } from '@/components/ui/ResultTable';
import type { TableColumn } from '@/components/ui/ResultTable';
import { InputField } from '@/components/ui/InputField';
import { useQuoteStyle, QUOTE_OPTIONS, type QuoteStyle } from '@/hooks/useQuoteStyle';
import { inspectUlid } from '@/utils/id-inspect';
import { IdInspectResult } from '@/components/tools/IdInspectResult';

/** 解析欄のサンプル（ULID 仕様の README にある例） */
const ULID_SAMPLE = '01ARZ3NDEKTSV4RRFFQ69G5FAV';

interface UlidRow {
  id: string;
  timestamp: string;
}

function generateRows(count: number): UlidRow[] {
  return Array.from({ length: count }, () => {
    const id = ulid();
    const timestamp = new Date().toISOString();
    return { id, timestamp };
  });
}

/** 既存の ULID を貼り付けてタイムスタンプを読む */
function UlidInspector() {
  const [input, setInput] = useState('');
  const result = inspectUlid(input);

  return (
    <section
      aria-labelledby="ulid-inspect-heading"
      className="space-y-4 border-t border-default pt-6"
    >
      <h2 id="ulid-inspect-heading" className="body-emphasis text-default">
        既存の ULID を解析
      </h2>
      <InputField
        id="ulid-inspect-input"
        label="ULID"
        value={input}
        onChange={setInput}
        placeholder={ULID_SAMPLE}
        mono
        autoComplete="off"
        spellCheck={false}
        error={result && !result.ok ? result.error : undefined}
        hint={
          result && !result.ok && result.detail
            ? result.detail
            : '貼り付けるとタイムスタンプを読み取ります（大文字小文字は区別しません）'
        }
        onSampleClick={() => setInput(ULID_SAMPLE)}
        headerRight={
          input !== '' && (
            <ClearButton
              onClick={() => {
                setInput('');
                // ボタンが消えてもキーボード操作の位置を失わないよう入力欄へ戻す
                document.getElementById('ulid-inspect-input')?.focus();
              }}
            />
          )
        }
      />
      {/* 読み上げは 1 行の要約だけにする（ui-conventions 2.5）。生成結果の role="status" と
         区別するため role は付けず aria-live だけの常設領域にする（a11y-live-region.spec の陽性対照） */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {result?.ok ? `タイムスタンプ ${result.iso}` : ''}
      </p>
      {result?.ok && (
        <IdInspectResult
          label="ULID の解析結果"
          rows={[
            {
              label: 'ULID',
              value: (
                <>
                  <span className="text-primary">{result.timePart}</span>
                  <span>{result.randomPart}</span>
                </>
              ),
              copy: result.normalized,
            },
            { label: 'タイムスタンプ（ISO 8601）', value: result.iso, copy: result.iso },
            {
              label: 'Unix 時刻（ミリ秒）',
              value: String(result.unixMs),
              copy: String(result.unixMs),
            },
            { label: 'ランダム部（80 bit）', value: result.randomPart },
          ]}
        />
      )}
    </section>
  );
}

export function UlidGeneratorTool() {
  const [rows, setRows] = useState<UlidRow[]>([]);
  const { quoteStyle, setQuoteStyle, formatId, formatAll } = useQuoteStyle();

  const allUlids = formatAll(rows.map((r) => r.id));

  const columns: TableColumn<UlidRow>[] = [
    {
      key: 'no',
      header: 'No.',
      headerAlign: 'right',
      cellAlign: 'right',
      width: '3.5rem',
      className: 'text-muted tabular-nums',
      render: (_, i) => i + 1,
    },
    {
      key: 'ulid',
      header: 'ULID',
      className: 'font-mono whitespace-nowrap',
      render: (row) => (
        <>
          <span className="text-primary">{row.id.slice(0, 10)}</span>
          <span>{row.id.slice(10)}</span>
        </>
      ),
    },
    {
      key: 'timestamp',
      header: 'タイムスタンプ（ISO 8601）',
      className: 'font-mono text-muted whitespace-nowrap',
      render: (row) => row.timestamp,
    },
    {
      key: 'copy',
      header: 'コピー',
      headerAlign: 'center',
      cellAlign: 'center',
      width: '6rem',
      cellPadding: 'compact',
      className: 'whitespace-nowrap',
      render: (row) => <CopyButton text={formatId(row.id)} compact />,
    },
  ];

  return (
    <div className="space-y-6">
      <CountInput
        id="ulid-count"
        defaultValue={10}
        onGenerate={(count) => setRows(generateRows(count))}
      />

      {rows.length > 0 && (
        <div role="status" aria-live="polite">
          <ResultTable
            rows={rows}
            columns={columns}
            getKey={(row) => row.id}
            minWidth="36rem"
            renderHeader={() => (
              <>
                <span className="body-emphasis text-default">{rows.length} 件生成</span>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="shrink-0">
                    <ToggleGroup<QuoteStyle>
                      options={QUOTE_OPTIONS}
                      value={quoteStyle}
                      onChange={setQuoteStyle}
                      ariaLabel="クォートスタイル"
                      size="sm"
                    />
                  </div>
                  <div className="shrink-0">
                    <CopyButton text={allUlids} label="すべてコピー" />
                  </div>
                  <ClearButton onClick={() => setRows([])} />
                </div>
              </>
            )}
          />
        </div>
      )}

      <UlidInspector />
    </div>
  );
}
