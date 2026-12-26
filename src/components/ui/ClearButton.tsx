import { COMPACT_BUTTON_SHAPE_CLASSES } from './_compactButton';
import { cx } from '@/utils/cx';

interface Props {
  onClick: () => void;
  className?: string;
  /**
   * クリア後にフォーカスを移す要素の id（通常は主な入力欄）。
   * 入力があるときだけ表示するクリアボタンは押すと消えるため、フォーカスが body に落ちないよう指定する。
   */
  focusAfterClearId?: string;
  /**
   * 同じ画面に複数あるときに区別する読み上げ名（例: 「バーコード 1 をクリア」）。
   * 見える文字「クリア」を必ず含める（WCAG 2.5.3）。
   */
  ariaLabel?: string;
}

/**
 * クリアボタン。DADS Button の text variant・sm サイズ（docs/decisions.md [140]）。
 *
 * style: `src/styles/components/button.css`（`@layer components`） の `.btn-action` / `.btn-action--text` を参照
 * （ActionButton の text variant と同じ class。寸法は COMPACT_BUTTON_SHAPE_CLASSES）。
 */
export function ClearButton({ onClick, className = '', focusAfterClearId, ariaLabel }: Props) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => {
        onClick();
        if (focusAfterClearId) document.getElementById(focusAfterClearId)?.focus();
      }}
      className={cx(
        'btn-action btn-action--text inline-flex items-center justify-center whitespace-nowrap',
        COMPACT_BUTTON_SHAPE_CLASSES,
        className
      )}
    >
      クリア
    </button>
  );
}
