import { useId, useState, type DragEvent, type ReactNode } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { FileInputButton } from '@/components/ui/FileInputButton';
import { hasFiles } from '@/hooks/useTextFileInput';
import { cx } from '@/utils/cx';

interface Props {
  /** 枠の説明。何のファイルを入れるかをここで伝える（ボタン名は「ファイルを選択」で固定） */
  description: ReactNode;
  /** 対応形式・上限などの補足 */
  hint?: ReactNode;
  /** ファイル選択ダイアログで絞り込む MIME タイプ / 拡張子（ドロップは絞り込まない） */
  accept?: string;
  /** 選択またはドロップされたファイルを受け取る */
  onFile: (file: File) => void;
  /** true のときは選択もドロップも受け付けない */
  disabled?: boolean;
  /** input 要素の id */
  inputId?: string;
  /** 枠の末尾に置く要素（選択中のファイル名など） */
  children?: ReactNode;
}

/**
 * ファイル自体を入力にするツールのドロップ枠。破線の枠の中に説明と「ファイルを選択」ボタンを置き、
 * 枠全体をドロップ先にする。ファイルの中身を入力欄に読み込むツールは、
 * 入力欄のラベル行の「ファイルを開く」（`OpenFileButton` / `TextFileButton`）を使う。
 *
 * ドロップはファイルを含むドラッグだけ扱い、1 つずつ受け付ける（複数は断る。`useTextFileInput` と同じ）。
 * 無効のときもドロップの既定動作（ブラウザがファイルを開く）は止める。
 */
export function FileDropZone({
  description,
  hint,
  accept,
  onFile,
  disabled = false,
  inputId,
  children,
}: Props) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropError, setDropError] = useState('');
  const id = useId();
  const descriptionId = `${id}-description`;
  const hintId = `${id}-hint`;

  const takeFile = (file: File) => {
    setDropError('');
    onFile(file);
  };

  return (
    <div
      onDragOver={(e: DragEvent<HTMLElement>) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        if (!disabled) setIsDragOver(true);
      }}
      onDragLeave={(e: DragEvent<HTMLElement>) => {
        // 子要素（ボタンや説明）へ移っただけなら外れたことにしない
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        setIsDragOver(false);
      }}
      onDrop={(e: DragEvent<HTMLElement>) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setIsDragOver(false);
        if (disabled) return;
        const files = e.dataTransfer.files;
        if (files.length !== 1) {
          setDropError(
            files.length === 0
              ? 'ファイルを読み込めませんでした。'
              : 'ファイルは1つずつドロップしてください。'
          );
          return;
        }
        takeFile(files[0]);
      }}
      className={cx(
        'file-drop-zone flex flex-col items-center gap-3 border border-dashed border-default p-6 text-center',
        isDragOver && 'is-drag-over'
      )}
    >
      <p id={descriptionId} className="text-muted">
        {description}
      </p>
      <FileInputButton
        accept={accept}
        disabled={disabled}
        id={inputId}
        describedBy={hint ? `${descriptionId} ${hintId}` : descriptionId}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          // 同じファイルを続けて選んでも change が発火するよう空にする
          e.currentTarget.value = '';
          if (file) takeFile(file);
        }}
      >
        ファイルを選択
      </FileInputButton>
      {hint && (
        <p id={hintId} className="caption text-muted">
          {hint}
        </p>
      )}
      {dropError && <ErrorMessage message={dropError} />}
      {children}
    </div>
  );
}
