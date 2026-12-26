import type { ReactNode } from 'react';
import { cx } from '@/utils/cx';
import type { TextFileInput } from '@/hooks/useTextFileInput';

interface Props {
  /** `useTextFileInput` の戻り値 */
  file: TextFileInput;
  children: ReactNode;
  className?: string;
}

/**
 * 子要素（入力欄）の範囲をファイルのドロップ先にする。
 * ファイルをドラッグしている間だけ枠を表示する（`.file-drop-zone` は components/form.css）。
 * テキストのドラッグは扱わず、入力欄の既定の動作に任せる。
 */
export function TextFileDropZone({ file, children, className }: Props) {
  return (
    <div
      {...file.dropTargetProps}
      className={cx('file-drop-zone', file.isDragOver && 'is-drag-over', className)}
    >
      {children}
    </div>
  );
}
