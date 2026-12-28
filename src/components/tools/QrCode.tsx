import { useState, useEffect, useRef } from 'react';
import { createQrSvg, escapeXmlText, withQrPixelSize, type QrErrorLevel } from '@/utils/qrcode';
import { InputField } from '@/components/ui/InputField';
import { ClearButton } from '@/components/ui/ClearButton';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { DownloadButtonGroup } from '@/components/ui/DownloadButtonGroup';
import { downloadSvgElement, downloadPngFromSvgContent } from '@/utils/download';
import { getErrorMessage } from '@/utils/errors';
import { ToggleGroup } from '@/components/ui/ToggleGroup';

const ERROR_LEVELS: { value: QrErrorLevel; label: string; desc: string }[] = [
  { value: 'L', label: 'L', desc: '7%' },
  { value: 'M', label: 'M', desc: '15%' },
  { value: 'Q', label: 'Q', desc: '25%' },
  { value: 'H', label: 'H', desc: '30%' },
];

function generateQrSvg(text: string, errorLevel: QrErrorLevel): string | null {
  if (!text) return null;
  try {
    const svg = createQrSvg(text, errorLevel);
    // SR が SVG の意味を読み取れるよう role="img" + `<title>` を first child として
    // 注入する (issue #386)。`aria-label` は意図的に付けない: ARIA Accessible Name
    // and Description Computation 4.3.1 で aria-label があると `<title>` が name
    // 計算から除外され、URL 等の本文が読まれなくなる (PR #434 レビュー指摘)。
    // escapeXmlText は XML で使えない制御文字も除くので、SVG 保存したファイルも
    // XML として読める (issue #1097)。
    const title = `<title>QRコード: ${escapeXmlText(text)}</title>`;
    // title は利用者の入力を含む。置換文字列に入れると `$1` や `$&` が置換パターンとして
    // 解釈されてエスケープ後の文字列が書き換わるため、置換関数で渡す (issue #1127)。
    return svg.replace(/<svg([^>]*)>/, (_, attrs: string) => `<svg${attrs} role="img">${title}`);
  } catch {
    return null;
  }
}

export function QrCodeGenerator() {
  const [text, setText] = useState('');
  const [errorLevel, setErrorLevel] = useState<QrErrorLevel>('M');
  const [svgHtml, setSvgHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  // sr-only live region 用の announcement テキスト。
  // 視覚プレビュー側 (svgHtml) は即時更新するが、announcement は 300ms debounce 後に
  // 1 度だけ更新することで SR の「QRコード QRコード ...」連呼を防ぐ (issue #435)。
  const [announcement, setAnnouncement] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  // 表示中の QR の世代。PNG 変換を待つ間に入力が変わったら、古い変換の失敗は表示しない。
  const qrVersionRef = useRef(0);

  // 入力や誤り訂正レベルが変われば前回のダウンロードエラーは無関係になるので消す。
  useEffect(() => {
    qrVersionRef.current += 1;
    setDownloadError('');
  }, [svgHtml]);

  useEffect(() => {
    if (!text.trim()) {
      setSvgHtml(null);
      setError('');
      return;
    }
    const svg = generateQrSvg(text.trim(), errorLevel);
    if (svg) {
      setSvgHtml(svg);
      setError('');
    } else {
      setSvgHtml(null);
      setError('QRコードを生成できませんでした。テキストが長すぎる可能性があります。');
    }
  }, [text, errorLevel]);

  // svgHtml の変化を 300ms debounce して sr-only announcement を更新する。
  // 連続入力中は cleanup で timer をキャンセル + announcement を空に戻すことで、
  // 同一文言「QRコードを生成しました」でも入力 stable のたびに毎回 announce される。
  useEffect(() => {
    if (!svgHtml) {
      setAnnouncement('');
      return;
    }
    setAnnouncement('');
    const t = setTimeout(() => setAnnouncement('QRコードを生成しました'), 300);
    return () => clearTimeout(t);
  }, [svgHtml]);

  const handleDownloadSvg = () => {
    if (!containerRef.current) return;
    const svgEl = containerRef.current.querySelector('svg');
    if (!svgEl) return;
    setDownloadError('');
    try {
      downloadSvgElement(svgEl, 'qrcode.svg');
    } catch (e) {
      setDownloadError(getErrorMessage(e, 'SVG ダウンロードに失敗しました'));
    }
  };

  // プレビューの描画サイズ（200px）ではなく viewBox の整数倍で書き出し、
  // モジュール境界を滲ませない（withQrPixelSize のコメント参照）。
  // PNG には読み上げ用の role / <title> が要らないので、title を足す前の素の SVG から作る。
  // 変換失敗は reject されるので ErrorMessage で通知する（JanCode / Gs1Databar と同じ pattern）。
  const handleDownloadPng = async () => {
    const value = text.trim();
    if (!value) return;
    const version = qrVersionRef.current;
    setDownloadError('');
    try {
      await downloadPngFromSvgContent(
        withQrPixelSize(createQrSvg(value, errorLevel)),
        'qrcode.png'
      );
    } catch (e) {
      if (version !== qrVersionRef.current) return;
      setDownloadError(getErrorMessage(e, 'PNG ダウンロードに失敗しました'));
    }
  };

  return (
    <div className="space-y-6">
      {/* テキスト入力 */}
      <div className="qr-text-input">
        <InputField
          id="qr-text"
          label="テキスト / URL"
          value={text}
          onChange={setText}
          placeholder="https://example.com"
          multiline
          rows={3}
          resize
          onSampleClick={() => setText('https://example.com')}
          headerRight={
            text && <ClearButton onClick={() => setText('')} focusAfterClearId="qr-text" />
          }
        />
      </div>

      {/* 誤り訂正レベル */}
      <div>
        <p className="body-emphasis text-default mb-1">誤り訂正レベル</p>
        <div className="flex items-center gap-2 flex-wrap">
          <ToggleGroup
            options={ERROR_LEVELS.map(({ value, label }) => ({ value, label }))}
            value={errorLevel}
            onChange={setErrorLevel}
            ariaLabel="誤り訂正レベル"
          />
          <span className="caption text-muted">
            復元率: {ERROR_LEVELS.find((e) => e.value === errorLevel)?.desc}
          </span>
        </div>
      </div>

      {/* エラー */}
      {error && <ErrorMessage message={error} />}

      {/* sr-only live region: 視覚プレビューとは分離し、入力 stable 後にだけ
          一度だけ announce する (issue #435)。SVG <title> を直接 live region に
          含めると入力 1 文字ごとに「QRコード: h, QRコード: ht...」と連呼される
          ため、視覚 div の role="status" は外し、短文だけここで通知する。 */}
      <span role="status" aria-live="polite" className="sr-only" data-testid="qr-announcement">
        {announcement}
      </span>

      {/* QRコード表示 (視覚プレビューは即時更新、live region は持たない) */}
      {svgHtml && (
        <div className="rounded-lg border border-default overflow-hidden">
          <div className="px-4 py-3 bg-subtle border-b border-default">
            <span className="body-emphasis text-default">プレビュー</span>
          </div>
          <div className="flex flex-col items-center gap-6 p-8 bg-default">
            <div
              ref={containerRef}
              data-testid="qr-code-container"
              className="w-[200px] h-[200px]"
              // createQrSvg の図形に加えるユーザー入力は generateQrSvg で title 用に
              // XML エスケープする。この境界は QR SVG の回帰テストで検証する。
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
            <DownloadButtonGroup
              onDownloadSvg={handleDownloadSvg}
              onDownloadPng={handleDownloadPng}
            />
          </div>
        </div>
      )}

      {downloadError && (
        <ErrorMessage message={`ダウンロードエラー: ${downloadError}`} variant="block" />
      )}
    </div>
  );
}
