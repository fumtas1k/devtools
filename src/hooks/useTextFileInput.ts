import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { readTextFile } from '@/utils/text-file';

interface Options {
  /** 読み込めるファイルの上限（バイト） */
  maxBytes: number;
  /**
   * 読み込みに成功したときに呼ぶ。文字列を返すと、読み上げ用の完了通知の後ろに付け足す
   * （変換元を切り替えた等、画面の別の場所が変わったことを伝える用途）。
   */
  onLoad: (text: string, file: File) => string | void;
}

/** ドラッグ中のデータにファイルが含まれるか（テキストのドラッグは入力欄の既定動作に任せる） */
export function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer.types).includes('Files');
}

/**
 * テキストファイルの読み込み（ファイル選択とドラッグ&ドロップ）をまとめるフック。
 *
 * 読み込み中に入力欄が編集・クリアされたら、利用側は `cancel()` を呼ぶ。
 * 世代番号で古い読み込み結果を捨てるので、後から終わった読み込みで入力が上書きされない。
 */
export function useTextFileInput({ maxBytes, onLoad }: Options) {
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const generation = useRef(0);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  const load = useCallback(
    async (file: File) => {
      const current = ++generation.current;
      setError('');
      setStatus('');
      const result = await readTextFile(file, maxBytes);
      if (current !== generation.current) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const note = onLoadRef.current(result.text, file);
      setStatus(`${file.name} を読み込みました。${note ?? ''}`);
    },
    [maxBytes]
  );

  const cancel = useCallback(() => {
    generation.current++;
    setError('');
    setStatus('');
  }, []);

  const onFileChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // 同じファイルを続けて選んでも change が発火するよう空にする
      e.target.value = '';
      if (file) void load(file);
    },
    [load]
  );

  const dropTargetProps = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setIsDragOver(true);
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      // 子要素（入力欄やボタン）へ移っただけなら外れたことにしない
      if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
      setIsDragOver(false);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!hasFiles(e)) return;
      // 既定の動作（ブラウザがファイルを開く・パスを挿入する）を止める
      e.preventDefault();
      setIsDragOver(false);
      const files = e.dataTransfer.files;
      if (files.length !== 1) {
        generation.current++;
        setStatus('');
        setError(
          files.length === 0
            ? 'ファイルを読み込めませんでした。'
            : 'ファイルは1つずつドロップしてください。'
        );
        return;
      }
      void load(files[0]);
    },
  };

  return { error, status, isDragOver, cancel, onFileChange, dropTargetProps };
}

export type TextFileInput = ReturnType<typeof useTextFileInput>;
