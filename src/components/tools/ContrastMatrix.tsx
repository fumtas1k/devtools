/**
 * コントラスト比マトリクス。
 * N 色の全組合せ（行=前景, 列=背景）について WCAG コントラスト比（AA/AAA 合否）と
 * APCA Lc を併記する。計算はすべてブラウザ内で完結し外部送信しない。
 *
 * CSP 対応: style-src 'unsafe-inline' 撤去済みのため inline style は使用不可。
 * セルのプレビュー色（ユーザー入力の任意色）は useDynamicStyleSheet で
 * per-instance scoped な CSS ルール（色ごとの color / background）を
 * 注入して適用する。
 * 淡色化フィルタは .cell-dimmed class（opacity: 0.3）で表現する。
 */
import { useMemo, useState } from 'react';
import { InputField } from '@/components/ui/InputField';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { NotificationBanner } from '@/components/ui/NotificationBanner';
import { RemoveButton } from '@/components/ui/RemoveButton';
import { useDynamicStyleSheet } from '@/hooks/useDynamicStyleSheet';
import { parseColor, buildMatrix, rgbToCss } from '@/utils/contrast';
import type { ColorEntry } from '@/utils/contrast';

type FilterMode = 'all' | 'aa' | 'aaa';

const FILTER_OPTIONS: { value: FilterMode; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: 'aa', label: 'AA 以上' },
  { value: 'aaa', label: 'AAA 以上' },
];

/** 入力行（HEX 文字列とラベルを保持。RGB はパース結果） */
interface ColorRow {
  id: string;
  label: string;
  hex: string;
}

const INITIAL_ROWS: ColorRow[] = [
  { id: 'c1', label: 'テキスト', hex: '#1a1a1a' },
  { id: 'c2', label: '背景', hex: '#ffffff' },
  { id: 'c3', label: 'プライマリ', hex: '#0017c1' },
  { id: 'c4', label: 'アクセント', hex: '#d32f2f' },
];

let idCounter = 0;
const nextId = () => `c-${++idCounter}`;

/** color input には #rrggbb が必要。#rgb / rgb() を #rrggbb に正規化する。 */
function toHex(input: string): string {
  const rgb = parseColor(input);
  if (!rgb) return '#000000';
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(rgb.r)}${h(rgb.g)}${h(rgb.b)}`;
}

export function ContrastMatrixTool() {
  const [rows, setRows] = useState<ColorRow[]>(INITIAL_ROWS);
  const [filter, setFilter] = useState<FilterMode>('all');

  const updateRow = (id: string, patch: Partial<ColorRow>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, { id: nextId(), label: '', hex: '#000000' }]);
  const removeRow = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));

  // パース済みの有効色のみマトリクス対象にする
  const validColors = useMemo<ColorEntry[]>(
    () =>
      rows
        .map((r) => {
          const rgb = parseColor(r.hex);
          return rgb ? { id: r.id, label: r.label || r.hex, rgb } : null;
        })
        .filter((x): x is ColorEntry => x !== null),
    [rows]
  );

  const matrix = useMemo(() => buildMatrix(validColors), [validColors]);
  // セレクタは内部の連番、色は検証済み RGB から生成する。
  const dynClass = useDynamicStyleSheet((cls) =>
    validColors
      .map(({ rgb }, index) => {
        const color = rgbToCss(rgb);
        return `.${cls} .cell-fg-${index} { color: ${color}; }\n.${cls} .cell-bg-${index} { background: ${color}; }`;
      })
      .join('\n')
  );

  return (
    <div className={`space-y-6 ${dynClass}`}>
      <section className="space-y-3">
        <h2 className="body-emphasis text-default">色の一覧</h2>
        {/* 列見出しは行ごとに繰り返さず、独立したヘッダ行に一度だけ表示する。
           各入力には sr-only ラベルがあるため、このヘッダは装飾扱い（aria-hidden）にして
           支援技術での重複読み上げを防ぐ。データ行と同じ flex 構造で各列幅を一致させる。 */}
        <div className="flex items-end gap-2" aria-hidden="true">
          <span className="w-12 shrink-0" />
          <span className="body-emphasis text-default min-w-0 max-w-32 flex-1">色</span>
          <span className="body-emphasis text-default min-w-0 max-w-40 flex-1">ラベル</span>
          <span className="w-8 shrink-0" />
        </div>
        {rows.map((row, i) => {
          const invalid = parseColor(row.hex) === null;
          return (
            // items-start: エラー文言で HEX 列が縦に伸びても入力ボックスの上端が揃い、
            // 隣のラベル欄・カラーピッカー・削除ボタンが押し下げられて段差にならない。
            <div key={row.id} className="flex items-start gap-2">
              <input
                type="color"
                aria-label={`${row.label || '色'}のカラーピッカー`}
                value={parseColor(row.hex) ? toHex(row.hex) : '#000000'}
                onChange={(e) => updateRow(row.id, { hex: e.target.value })}
                className="h-12 w-12 shrink-0 rounded-md border border-input"
              />
              <div className="min-w-0 max-w-32 flex-1">
                <InputField
                  id={`hex-${row.id}`}
                  label="色"
                  labelVisible={false}
                  value={row.hex}
                  onChange={(v) => updateRow(row.id, { hex: v })}
                  error={invalid ? '不正な色' : undefined}
                  mono
                />
              </div>
              <div className="min-w-0 max-w-40 flex-1">
                <InputField
                  id={`label-${row.id}`}
                  label="ラベル"
                  labelVisible={false}
                  value={row.label}
                  onChange={(v) => updateRow(row.id, { label: v })}
                  placeholder="任意"
                />
              </div>
              {/* 入力欄（48px）の縦中央に合わせる */}
              <div className="flex h-12 shrink-0 items-center">
                <RemoveButton
                  label={`色 ${i + 1}${row.label || row.hex ? `（${row.label || row.hex}）` : ''} を削除`}
                  onClick={() => removeRow(row.id)}
                  disabled={rows.length <= 2}
                />
              </div>
            </div>
          );
        })}
        <button type="button" onClick={addRow} className="caption text-link-plain btn-link-plain">
          ＋ 色を追加
        </button>
      </section>

      <NotificationBanner variant="info" title="不透明色のみ対応">
        アルファ付き（半透明）の色は v1 では非対応です。HEX（#rgb / #rrggbb）と rgb()
        を入力できます。
      </NotificationBanner>

      <ToggleGroup
        options={FILTER_OPTIONS}
        value={filter}
        onChange={setFilter}
        ariaLabel="合否フィルタ"
      />

      {validColors.length < 2 ? (
        <p className="caption text-muted">
          有効な色を 2 つ以上入力するとマトリクスが表示されます。
        </p>
      ) : (
        // 狭い画面では横にスクロールする。表の中に操作できる要素がないため、キーボードで
        // スクロールできるよう領域自体をフォーカス可能にする（WCAG 2.1.1、axe の
        // scrollable-region-focusable。#1091）。親の外にはみ出さないよう focus-inset で内側に描く
        <div
          className="overflow-x-auto focus-inset"
          role="region"
          aria-label="コントラスト比マトリクス"
          tabIndex={0}
        >
          <table className="border-collapse">
            <caption className="sr-only">行が前景色、列が背景色のコントラスト比マトリクス</caption>
            <thead>
              <tr>
                <th className="caption text-muted p-2 text-left">前景 ＼ 背景</th>
                {validColors.map((bg) => (
                  <th key={bg.id} className="caption p-2 text-left">
                    {bg.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {validColors.map((fg, rowIdx) => (
                <tr key={fg.id}>
                  <th scope="row" className="caption p-2 text-left whitespace-nowrap">
                    {fg.label}
                  </th>
                  {validColors.map((bg, colIdx) => {
                    const cell = matrix[rowIdx][colIdx];
                    const dimmed =
                      (filter === 'aa' && !cell.levels.aaNormal) ||
                      (filter === 'aaa' && !cell.levels.aaaNormal);
                    if (cell.sameColor) {
                      return <td key={bg.id} className="bg-subtle p-2" aria-hidden="true" />;
                    }
                    return (
                      <td
                        key={bg.id}
                        className={`p-2 align-top border border-input${dimmed ? ' cell-dimmed' : ''}`}
                      >
                        <div className="rounded p-2 cell-preview-wrap" data-cell-preview>
                          <span className={`cell-fg-${rowIdx}`}>
                            <span className={`cell-bg-${colIdx} rounded px-1`}>サンプル</span>
                          </span>
                        </div>
                        <div className="caption font-mono mt-1">{cell.ratio.toFixed(2)}:1</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <StatusBadge tone={cell.levels.aaNormal ? 'success' : 'error'}>
                            AA {cell.levels.aaNormal ? '○' : '×'}
                          </StatusBadge>
                          <StatusBadge tone={cell.levels.aaaNormal ? 'success' : 'error'}>
                            AAA {cell.levels.aaaNormal ? '○' : '×'}
                          </StatusBadge>
                        </div>
                        <div className="caption text-muted mt-1">Lc {cell.apca.toFixed(1)}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
