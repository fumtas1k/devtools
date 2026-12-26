import { useState } from 'react';
import { cx } from '@/utils/cx';
import { v4 as uuidv4, v7 as uuidv7 } from 'uuid';
import { CopyButton } from '@/components/ui/CopyButton';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { CountInput } from '@/components/ui/CountInput';
import { ClearButton } from '@/components/ui/ClearButton';
import { ResultTable } from '@/components/ui/ResultTable';
import type { TableColumn } from '@/components/ui/ResultTable';
import { parseUuidV7Fields, extractUuidV7Timestamp } from '@/utils/uuid-v7';
import { InputField } from '@/components/ui/InputField';
import { useQuoteStyle, QUOTE_OPTIONS, type QuoteStyle } from '@/hooks/useQuoteStyle';
import {
  inspectUuid,
  UUID_VARIANT_LABELS,
  UUID_VERSION_LABELS,
  type UuidInspection,
} from '@/utils/id-inspect';
import { IdInspectResult, type IdInspectRow } from '@/components/tools/IdInspectResult';

type UuidVersion = 'v7' | 'v4';

interface UuidRow {
  id: string;
  timestamp: string;
}

/** フィールド分解パネル用の class 定義 */
const FIELD_CLASSES = {
  unixTsMs: 'uuid-field-ts',
  ver: 'uuid-field-ver',
  randA: 'uuid-field-rand-a',
  varNibble: 'uuid-field-var',
  randB: 'uuid-field-rand-b',
} as const;

function generateRows(count: number, version: UuidVersion): UuidRow[] {
  return Array.from({ length: count }, () => {
    const id = version === 'v7' ? uuidv7() : uuidv4();
    return { id, timestamp: version === 'v7' ? extractUuidV7Timestamp(id) : '' };
  });
}

/** UUID 文字列を色分けして表示する */
function ColoredUuid({ uuid, quoteStyle }: { uuid: string; quoteStyle: QuoteStyle }) {
  const parts = uuid.split('-');
  const quote = quoteStyle === 'double' ? '"' : quoteStyle === 'single' ? "'" : '';
  const fullText = `${quote}${uuid}${quote}`;

  return (
    <span className="font-mono caption whitespace-nowrap" aria-label={fullText} title={fullText}>
      {quote && <span className="text-muted">{quote}</span>}
      <span className={FIELD_CLASSES.unixTsMs}>{parts[0]}</span>
      <span className="text-muted">-</span>
      <span className={FIELD_CLASSES.unixTsMs}>{parts[1]}</span>
      <span className="text-muted">-</span>
      <span className={FIELD_CLASSES.ver}>{parts[2][0]}</span>
      <span className={FIELD_CLASSES.randA}>{parts[2].substring(1)}</span>
      <span className="text-muted">-</span>
      <span className={FIELD_CLASSES.varNibble}>{parts[3][0]}</span>
      <span className={FIELD_CLASSES.randB}>{parts[3].substring(1)}</span>
      <span className="text-muted">-</span>
      <span className={FIELD_CLASSES.randB}>{parts[4]}</span>
      {quote && <span className="text-muted">{quote}</span>}
    </span>
  );
}

/** フィールド分解パネル */
function FieldBreakdownPanel({ uuid }: { uuid: string }) {
  const fields = parseUuidV7Fields(uuid);

  const fieldDefs = [
    { key: 'unix_ts_ms', bits: '48bit', value: fields.unixTsMs, className: FIELD_CLASSES.unixTsMs },
    { key: 'ver', bits: '4bit', value: fields.ver, className: FIELD_CLASSES.ver },
    { key: 'rand_a', bits: '12bit', value: fields.randA, className: FIELD_CLASSES.randA },
    { key: 'var', bits: '2bit', value: fields.varNibble, className: FIELD_CLASSES.varNibble },
    { key: 'rand_b', bits: '62bit', value: fields.randB, className: FIELD_CLASSES.randB },
  ] as const;

  return (
    <div className="rounded-lg p-3 bg-subtle border border-default">
      <p className="caption text-muted mb-2">フィールド分解</p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {fieldDefs.map((f) => (
          <div key={f.key} className="flex flex-col gap-0.5">
            <span className="caption text-muted uuid-field-key">
              {f.key} <span className="uuid-field-bits">({f.bits})</span>
            </span>
            <code
              className={cx(
                'font-mono whitespace-nowrap rounded px-1.5 py-0.5 bg-default border border-default caption',
                f.className
              )}
            >
              {f.value}
            </code>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 解析欄のサンプル（RFC 9562 Appendix A.6 の UUID v7 テストベクタ） */
const UUID_SAMPLE = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';

/** タイムスタンプを持たない UUID の説明 */
function noTimestampText(r: UuidInspection): string {
  if (r.special !== null || r.variant !== 'rfc9562') return '読み取りません';
  if (r.version === 2) return '読み取りません（v2 は時刻の一部をローカル ID に置き換えるため）';
  if (r.version === 8) return '読み取りません（v8 の中身は実装依存のため）';
  if (r.version === null || !UUID_VERSION_LABELS[r.version]) return '読み取りません';
  return '含まない';
}

function uuidInspectRows(r: UuidInspection): IdInspectRow[] {
  const rows: IdInspectRow[] = [
    { label: 'UUID（正規化）', value: r.normalized, copy: r.normalized },
  ];
  if (r.special !== null) {
    rows.push({
      label: '種類',
      value: r.special === 'nil' ? 'Nil UUID（全ビット 0）' : 'Max UUID（全ビット 1）',
    });
  }
  rows.push({ label: 'バリアント', value: UUID_VARIANT_LABELS[r.variant] });
  rows.push({
    label: 'バージョン',
    value:
      r.version === null
        ? '—'
        : `v${r.version}${UUID_VERSION_LABELS[r.version] ? `: ${UUID_VERSION_LABELS[r.version]}` : '（未定義）'}`,
  });
  if (r.timestamp) {
    rows.push({
      label: 'タイムスタンプ（ISO 8601）',
      value: r.timestamp.iso,
      copy: r.timestamp.iso,
    });
    rows.push({
      label: 'Unix 時刻（ミリ秒）',
      value: String(r.timestamp.unixMs),
      copy: String(r.timestamp.unixMs),
    });
  } else {
    rows.push({ label: 'タイムスタンプ', value: noTimestampText(r) });
  }
  if (r.clockSeq !== null && r.node !== null) {
    rows.push({ label: 'clock_seq（14 bit）', value: String(r.clockSeq) });
    rows.push({ label: 'node（48 bit）', value: r.node });
  }
  return rows;
}

/** 既存の UUID を貼り付けてバージョン・バリアント・時刻を読む */
function UuidInspector() {
  const [input, setInput] = useState('');
  const result = inspectUuid(input);

  return (
    <section
      aria-labelledby="uuid-inspect-heading"
      className="space-y-4 border-t border-default pt-6"
    >
      <h2 id="uuid-inspect-heading" className="body-emphasis text-default">
        既存の UUID を解析
      </h2>
      <InputField
        id="uuid-inspect-input"
        label="UUID"
        value={input}
        onChange={setInput}
        placeholder={UUID_SAMPLE}
        mono
        autoComplete="off"
        spellCheck={false}
        error={result && !result.ok ? result.error : undefined}
        hint={
          result && !result.ok && result.detail
            ? result.detail
            : '貼り付けるとバージョン・バリアントと、v1 / v6 / v7 はタイムスタンプを読み取ります（ハイフンなし・{} 付き・urn:uuid: も可）'
        }
        onSampleClick={() => setInput(UUID_SAMPLE)}
        headerRight={
          input !== '' && (
            <ClearButton
              onClick={() => {
                setInput('');
                // ボタンが消えてもキーボード操作の位置を失わないよう入力欄へ戻す
                document.getElementById('uuid-inspect-input')?.focus();
              }}
            />
          )
        }
      />
      {/* 読み上げは 1 行の要約だけにする（ui-conventions 2.5）。生成結果の role="status" と
         区別するため role は付けず aria-live だけの常設領域にする（a11y-live-region.spec の陽性対照） */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {result?.ok
          ? `${result.version === null ? 'バージョンなし' : `UUID v${result.version}`}${
              result.timestamp ? `、タイムスタンプ ${result.timestamp.iso}` : ''
            }`
          : ''}
      </p>
      {result?.ok && (
        <>
          <IdInspectResult label="UUID の解析結果" rows={uuidInspectRows(result)} />
          {result.version === 7 && <FieldBreakdownPanel uuid={result.normalized} />}
        </>
      )}
    </section>
  );
}

export function UuidV7GeneratorTool() {
  const [version, setVersion] = useState<UuidVersion>('v7');
  const [rows, setRows] = useState<UuidRow[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const { quoteStyle, setQuoteStyle, formatId, formatAll } = useQuoteStyle();

  const allUuids = formatAll(rows.map((r) => r.id));

  const columns: TableColumn<UuidRow>[] = [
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
      key: 'uuid',
      header: version === 'v7' ? 'UUID' : 'UUID v4',
      render: (row) =>
        version === 'v7' ? (
          <ColoredUuid uuid={row.id} quoteStyle={quoteStyle} />
        ) : (
          <span className="font-mono caption whitespace-nowrap">{formatId(row.id)}</span>
        ),
    },
    ...(version === 'v7'
      ? [
          {
            key: 'timestamp',
            header: 'タイムスタンプ（ISO 8601）',
            className: 'font-mono text-muted whitespace-nowrap',
            render: (row: UuidRow) => row.timestamp,
          },
        ]
      : []),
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
      <div>
        <p className="body-emphasis text-default block mb-1">UUID バージョン</p>
        <ToggleGroup<UuidVersion>
          options={[
            { value: 'v7', label: 'UUID v7' },
            { value: 'v4', label: 'UUID v4' },
          ]}
          value={version}
          onChange={(nextVersion) => {
            if (nextVersion !== version) {
              setVersion(nextVersion);
              setRows([]);
              setSelectedIndex(null);
            }
          }}
          ariaLabel="UUID バージョン"
          layout="wrap"
        />
      </div>
      <CountInput
        id="uuid-count"
        defaultValue={10}
        onGenerate={(count) => {
          const newRows = generateRows(count, version);
          setRows(newRows);
          setSelectedIndex(version === 'v7' && newRows.length > 0 ? 0 : null);
        }}
      />

      {rows.length > 0 && (
        <div className="space-y-3" role="status" aria-live="polite">
          <ResultTable
            rows={rows}
            columns={columns}
            getKey={(row) => row.id}
            minWidth={version === 'v7' ? '42rem' : '30rem'}
            selectedIndex={selectedIndex}
            onRowClick={version === 'v7' ? setSelectedIndex : undefined}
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
                    <CopyButton text={allUuids} label="すべてコピー" />
                  </div>
                  <ClearButton
                    onClick={() => {
                      setRows([]);
                      setSelectedIndex(null);
                    }}
                  />
                </div>
              </>
            )}
          />

          {version === 'v7' && selectedIndex !== null && rows[selectedIndex] && (
            <FieldBreakdownPanel uuid={rows[selectedIndex].id} />
          )}
        </div>
      )}

      <UuidInspector />
    </div>
  );
}
