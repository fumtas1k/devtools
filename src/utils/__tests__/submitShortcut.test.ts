import { describe, it, expect, vi } from 'vitest';
import type { KeyboardEvent } from 'react';
import { isSubmitShortcut, onSubmitShortcut, SUBMIT_SHORTCUT_KEYS } from '@/utils/submitShortcut';

function keyEvent(init: {
  key?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  isComposing?: boolean;
}): KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  return {
    key: init.key ?? 'Enter',
    metaKey: init.metaKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    nativeEvent: { isComposing: init.isComposing ?? false },
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe('submitShortcut', () => {
  it('Ctrl+Enter と Cmd+Enter をショートカットとみなす', () => {
    expect(isSubmitShortcut(keyEvent({ ctrlKey: true }))).toBe(true);
    expect(isSubmitShortcut(keyEvent({ metaKey: true }))).toBe(true);
  });

  it('修飾キーなしの Enter・他のキー・IME 変換中は対象外（陽性対照）', () => {
    expect(isSubmitShortcut(keyEvent({}))).toBe(false);
    expect(isSubmitShortcut(keyEvent({ key: 'a', ctrlKey: true }))).toBe(false);
    expect(isSubmitShortcut(keyEvent({ ctrlKey: true, isComposing: true }))).toBe(false);
  });

  it('ショートカットで run を呼び、既定動作を止める', () => {
    const run = vi.fn();
    const e = keyEvent({ ctrlKey: true });
    onSubmitShortcut(run)(e);
    expect(run).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it('実行できない状態では run を呼ばないが、既定動作は止める', () => {
    const run = vi.fn();
    const e = keyEvent({ metaKey: true });
    onSubmitShortcut(run, false)(e);
    expect(run).not.toHaveBeenCalled();
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it('ショートカット以外のキーでは何もしない', () => {
    const run = vi.fn();
    const e = keyEvent({});
    onSubmitShortcut(run)(e);
    expect(run).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('aria-keyshortcuts の値は Meta+Enter と Control+Enter', () => {
    expect(SUBMIT_SHORTCUT_KEYS).toBe('Meta+Enter Control+Enter');
  });
});
