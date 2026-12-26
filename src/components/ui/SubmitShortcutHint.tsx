/**
 * 主ボタンの横に置くショートカットの表示（Cmd/Ctrl+Enter）。
 * 読み上げはボタンの `aria-keyshortcuts`（`SUBMIT_SHORTCUT_KEYS`）に任せるので aria-hidden にする。
 * キーボードのないことが多いスマホ幅（md 未満）では出さない（docs/decisions.md [209]）。
 */
export function SubmitShortcutHint() {
  return (
    <kbd className="caption text-muted font-mono hidden md:inline" aria-hidden="true">
      Cmd/Ctrl+Enter
    </kbd>
  );
}
