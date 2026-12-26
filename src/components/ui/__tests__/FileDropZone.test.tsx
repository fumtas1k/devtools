// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { FileDropZone } from '@/components/ui/FileDropZone';

afterEach(() => {
  cleanup();
});

const DESCRIPTION = 'ファイルをドラッグ&ドロップ、または選択';

/** jsdom には DataTransfer が無いため、drop / dragover が読むプロパティだけを持つ値を渡す */
function transfer(files: File[], types = files.length > 0 ? ['Files'] : ['text/plain']) {
  return { files, types, dropEffect: 'none' };
}

function zone() {
  return screen.getByText(DESCRIPTION).parentElement as HTMLElement;
}

describe('FileDropZone', () => {
  it('ボタン名は「ファイルを選択」で、説明とヒントを枠の中に出す', () => {
    render(<FileDropZone description={DESCRIPTION} hint="10 MB まで" onFile={() => {}} />);
    expect(screen.getByLabelText('ファイルを選択')).toBeTruthy();
    expect(zone().contains(screen.getByText('10 MB まで'))).toBe(true);
    expect(zone().contains(screen.getByLabelText('ファイルを選択'))).toBe(true);
  });

  it('選択したファイルを渡し、同じファイルを選び直せるよう値を空にする', () => {
    const onFile = vi.fn();
    render(<FileDropZone description={DESCRIPTION} onFile={onFile} />);
    const input = screen.getByLabelText('ファイルを選択') as HTMLInputElement;
    const file = new File(['a'], 'a.txt');
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
    expect(input.value).toBe('');
  });

  it('枠へのドロップで 1 つのファイルを渡し、既定の動作を止める', () => {
    const onFile = vi.fn();
    render(<FileDropZone description={DESCRIPTION} onFile={onFile} />);
    const file = new File(['a'], 'a.txt');
    const dragOver = fireEvent.dragOver(zone(), { dataTransfer: transfer([file]) });
    expect(dragOver).toBe(false); // preventDefault された
    expect(zone().className).toContain('is-drag-over');
    const dropped = fireEvent.drop(zone(), { dataTransfer: transfer([file]) });
    expect(dropped).toBe(false);
    expect(onFile).toHaveBeenCalledWith(file);
    expect(zone().className).not.toContain('is-drag-over');
  });

  it('[陽性対照] 複数ファイルのドロップは断ってエラーを出し、次の選択で消す', () => {
    const onFile = vi.fn();
    render(<FileDropZone description={DESCRIPTION} onFile={onFile} />);
    fireEvent.drop(zone(), {
      dataTransfer: transfer([new File(['a'], 'a.txt'), new File(['b'], 'b.txt')]),
    });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByText('ファイルは1つずつドロップしてください。')).toBeTruthy();

    const file = new File(['c'], 'c.txt');
    fireEvent.change(screen.getByLabelText('ファイルを選択'), { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
    expect(screen.queryByText('ファイルは1つずつドロップしてください。')).toBeNull();
  });

  it('無効のときはドロップを受け付けないが、ブラウザがファイルを開く既定の動作は止める', () => {
    const onFile = vi.fn();
    render(<FileDropZone description={DESCRIPTION} onFile={onFile} disabled />);
    const file = new File(['a'], 'a.txt');
    expect(fireEvent.dragOver(zone(), { dataTransfer: transfer([file]) })).toBe(false);
    expect(zone().className).not.toContain('is-drag-over');
    expect(fireEvent.drop(zone(), { dataTransfer: transfer([file]) })).toBe(false);
    expect(onFile).not.toHaveBeenCalled();
    expect((screen.getByLabelText('ファイルを選択') as HTMLInputElement).disabled).toBe(true);
  });

  it('[陰性対照] テキストのドラッグは扱わない（既定の動作に任せる）', () => {
    const onFile = vi.fn();
    render(<FileDropZone description={DESCRIPTION} onFile={onFile} />);
    expect(fireEvent.dragOver(zone(), { dataTransfer: transfer([]) })).toBe(true);
    expect(fireEvent.drop(zone(), { dataTransfer: transfer([]) })).toBe(true);
    expect(onFile).not.toHaveBeenCalled();
  });
});

describe('FileDropZone の読み上げ', () => {
  it('説明とヒントを input の aria-describedby に結び付ける', () => {
    render(<FileDropZone description={DESCRIPTION} hint="10 MB まで" onFile={() => {}} />);
    const input = screen.getByLabelText('ファイルを選択');
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    const texts = ids.map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual([DESCRIPTION, '10 MB まで']);
  });
});
