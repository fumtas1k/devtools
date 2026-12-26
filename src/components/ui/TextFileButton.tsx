import type { ChangeEvent } from 'react';
import { FileInputButton } from '@/components/ui/FileInputButton';
import type { TextFileInput } from '@/hooks/useTextFileInput';

interface OpenFileButtonProps {
  /** ファイル選択時のコールバック */
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  /** ファイル選択ダイアログで絞り込む MIME タイプ / 拡張子 */
  accept?: string;
  /** 入力欄が複数あるとき、どの欄に読み込むかを読み上げで区別するための名前 */
  ariaLabel?: string;
}

/**
 * 「ファイルを開く」ボタン。ファイルの中身を入力欄に読み込むツールで、
 * 入力欄のラベル行（`InputField` の `headerRight`）に置く。
 * ファイル自体を入力にするツールは `FileDropZone`（「ファイルを選択」）を使う。
 */
export function OpenFileButton({ onChange, accept, ariaLabel }: OpenFileButtonProps) {
  return (
    <FileInputButton accept={accept} onChange={onChange}>
      <span aria-hidden={ariaLabel ? true : undefined}>ファイルを開く</span>
      {ariaLabel && <span className="sr-only">{ariaLabel}</span>}
    </FileInputButton>
  );
}

interface Props {
  /** `useTextFileInput` の戻り値 */
  file: TextFileInput;
  /** ファイル選択ダイアログで絞り込む MIME タイプ / 拡張子（ドロップは絞り込まない） */
  accept?: string;
  /** 入力欄が複数あるとき、どの欄に読み込むかを読み上げで区別するための名前 */
  ariaLabel?: string;
}

/**
 * `useTextFileInput` 用の「ファイルを開く」ボタン。入力欄のラベル行（`InputField` の `headerRight`）に置く。
 *
 * 読み込み結果は入力欄の値が変わるだけで読み上げられないため、
 * 常設の live region（sr-only）で完了を知らせる（ui-conventions 2.5 節）。
 * ツールの結果を表す `role="status"` と取り違えないよう、role は付けず aria-live だけにする。
 */
export function TextFileButton({ file, accept, ariaLabel }: Props) {
  return (
    <>
      <OpenFileButton accept={accept} onChange={file.onFileChange} ariaLabel={ariaLabel} />
      <span aria-live="polite" className="sr-only">
        {file.status}
      </span>
    </>
  );
}
