import type { KeyboardEvent, KeyboardEventHandler } from 'react';

/**
 * 主ボタンと同じ処理を入力欄から実行するショートカット（Cmd/Ctrl+Enter）。
 * 主ボタンの `aria-keyshortcuts` にこの値を付ける（docs/decisions.md [209]）。
 */
export const SUBMIT_SHORTCUT_KEYS = 'Meta+Enter Control+Enter';

/** IME 変換中の Enter は除く */
export function isSubmitShortcut(e: KeyboardEvent): boolean {
  return !e.nativeEvent.isComposing && e.key === 'Enter' && (e.metaKey || e.ctrlKey);
}

/**
 * 入力欄（またはそれを囲む要素）の onKeyDown に渡すハンドラを作る。
 * ショートカットのときは、実行できない状態でも既定動作（改行・将来の form 送信）を止める。
 */
export function onSubmitShortcut<T extends Element = Element>(
  run: () => void,
  canRun = true
): KeyboardEventHandler<T> {
  return (e) => {
    if (!isSubmitShortcut(e)) return;
    e.preventDefault();
    if (canRun) run();
  };
}
