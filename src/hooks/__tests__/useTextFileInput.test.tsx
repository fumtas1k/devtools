// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ChangeEvent, DragEvent } from 'react';
import { useTextFileInput } from '../useTextFileInput';

afterEach(cleanup);

function changeEvent(file: File) {
  const target = { files: [file], value: 'C:\\fakepath\\a.json' };
  return { event: { target } as unknown as ChangeEvent<HTMLInputElement>, target };
}

function dragEvent(types: string[], files: File[] = []) {
  const preventDefault = vi.fn();
  const event = {
    preventDefault,
    dataTransfer: { types, files, dropEffect: 'none' },
    currentTarget: { contains: () => false },
    relatedTarget: null,
  } as unknown as DragEvent<HTMLElement>;
  return { event, preventDefault };
}

describe('useTextFileInput', () => {
  it('選んだファイルを読み、完了を status に出す', async () => {
    const onLoad = vi.fn(() => 'モードを切り替えました。');
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    const { event, target } = changeEvent(new File(['{"a":1}'], 'a.json'));
    act(() => result.current.onFileChange(event));
    // 同じファイルを続けて選べるよう input を空にする
    expect(target.value).toBe('');
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith('{"a":1}', expect.any(File)));
    await waitFor(() =>
      expect(result.current.status).toBe('a.json を読み込みました。モードを切り替えました。')
    );
    expect(result.current.error).toBe('');
  });

  it('読めないファイルは onLoad を呼ばず error に出す', async () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 4, onLoad }));
    act(() => result.current.onFileChange(changeEvent(new File(['12345'], 'big.json')).event));
    await waitFor(() => expect(result.current.error).toContain('を超えるファイル'));
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('読み込み中に cancel したら結果を捨てる', async () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    let resolve!: (buffer: ArrayBuffer) => void;
    const file = new File(['{}'], 'slow.json');
    file.arrayBuffer = () => new Promise((r) => (resolve = r));
    act(() => result.current.onFileChange(changeEvent(file).event));
    act(() => result.current.cancel());
    await act(async () => resolve(new TextEncoder().encode('{}').buffer as ArrayBuffer));
    expect(onLoad).not.toHaveBeenCalled();
    expect(result.current.status).toBe('');
  });

  it('後から選んだファイルだけを反映する', async () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    let resolveFirst!: (buffer: ArrayBuffer) => void;
    const first = new File(['1'], 'first.json');
    first.arrayBuffer = () => new Promise((r) => (resolveFirst = r));
    act(() => result.current.onFileChange(changeEvent(first).event));
    act(() => result.current.onFileChange(changeEvent(new File(['2'], 'second.json')).event));
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith('2', expect.any(File)));
    await act(async () => resolveFirst(new TextEncoder().encode('1').buffer as ArrayBuffer));
    expect(onLoad).toHaveBeenCalledTimes(1);
  });

  it('ファイルのドロップを受け付け、ドラッグ中の表示を切り替える', async () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    const over = dragEvent(['Files']);
    act(() => result.current.dropTargetProps.onDragOver(over.event));
    expect(over.preventDefault).toHaveBeenCalled();
    expect(result.current.isDragOver).toBe(true);

    const drop = dragEvent(['Files'], [new File(['[1]'], 'd.json')]);
    act(() => result.current.dropTargetProps.onDrop(drop.event));
    expect(drop.preventDefault).toHaveBeenCalled();
    expect(result.current.isDragOver).toBe(false);
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith('[1]', expect.any(File)));
  });

  it('テキストのドラッグは止めない（入力欄の既定の動作に任せる）', () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    const over = dragEvent(['text/plain']);
    act(() => result.current.dropTargetProps.onDragOver(over.event));
    const drop = dragEvent(['text/plain']);
    act(() => result.current.dropTargetProps.onDrop(drop.event));
    expect(over.preventDefault).not.toHaveBeenCalled();
    expect(drop.preventDefault).not.toHaveBeenCalled();
    expect(result.current.isDragOver).toBe(false);
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('複数ファイルのドロップは断る', () => {
    const onLoad = vi.fn();
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad }));
    const drop = dragEvent(['Files'], [new File(['1'], 'a.json'), new File(['2'], 'b.json')]);
    act(() => result.current.dropTargetProps.onDrop(drop.event));
    expect(result.current.error).toBe('ファイルは1つずつドロップしてください。');
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('子要素へ移っただけの dragleave ではドラッグ中の表示を消さない', () => {
    const { result } = renderHook(() => useTextFileInput({ maxBytes: 1024, onLoad: vi.fn() }));
    act(() => result.current.dropTargetProps.onDragOver(dragEvent(['Files']).event));
    const child = document.createElement('textarea');
    const parent = document.createElement('div');
    parent.append(child);
    const leaveToChild = {
      currentTarget: parent,
      relatedTarget: child,
    } as unknown as DragEvent<HTMLElement>;
    act(() => result.current.dropTargetProps.onDragLeave(leaveToChild));
    expect(result.current.isDragOver).toBe(true);
    const leaveOut = {
      currentTarget: parent,
      relatedTarget: null,
    } as unknown as DragEvent<HTMLElement>;
    act(() => result.current.dropTargetProps.onDragLeave(leaveOut));
    expect(result.current.isDragOver).toBe(false);
  });
});
