// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ClearButton } from '@/components/ui/ClearButton';

afterEach(() => cleanup());

describe('ClearButton', () => {
  it('押すと onClick を呼ぶ', () => {
    const onClick = vi.fn();
    render(<ClearButton onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'クリア' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('focusAfterClearId を指定すると、押したあとその要素へフォーカスを移す（#1087）', () => {
    render(
      <>
        <input id="target-input" aria-label="入力" />
        <ClearButton onClick={() => undefined} focusAfterClearId="target-input" />
      </>
    );
    const button = screen.getByRole('button', { name: 'クリア' });
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(screen.getByLabelText('入力'));
  });

  it('focusAfterClearId がなければフォーカスを動かさない', () => {
    render(
      <>
        <input id="target-input" aria-label="入力" />
        <ClearButton onClick={() => undefined} />
      </>
    );
    const button = screen.getByRole('button', { name: 'クリア' });
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
  });

  it('ariaLabel で同じ画面の複数のクリアを区別でき、見える文字は「クリア」のまま', () => {
    render(<ClearButton onClick={() => undefined} ariaLabel="バーコード 1 をクリア" />);
    const button = screen.getByRole('button', { name: 'バーコード 1 をクリア' });
    expect(button.textContent).toBe('クリア');
  });
});
