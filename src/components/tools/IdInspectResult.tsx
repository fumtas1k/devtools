import type { ReactNode } from 'react';
import { CopyButton } from '@/components/ui/CopyButton';

/** 解析結果の 1 行。copy を渡した行だけコピーボタンを出す */
export interface IdInspectRow {
  label: string;
  value: ReactNode;
  copy?: string;
}

/**
 * ULID / UUID の解析結果を「項目名: 値」の一覧で表示する（ULID生成・UUID 生成で共用）。
 * モバイルはラベルを上・値を下に縦積み、md 以上は横並び。
 */
export function IdInspectResult({ rows, label }: { rows: IdInspectRow[]; label: string }) {
  return (
    <dl aria-label={label} className="rounded-lg border border-default px-4">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex flex-col gap-1 py-2 border-b border-default last:border-b-0 md:flex-row md:items-center md:gap-3"
        >
          <dt className="caption text-muted md:w-44 md:shrink-0">{row.label}</dt>
          <dd className="flex items-center gap-2 min-w-0 md:flex-1">
            <span className="caption font-mono text-default break-all">{row.value}</span>
            {row.copy !== undefined && (
              <CopyButton text={row.copy} ariaLabel={`${row.label}をコピー`} compact />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
