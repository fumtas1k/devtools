import qrcode from 'qrcode-generator';

/**
 * qrcode-generatorのデフォルトの文字コード扱いはISO-8859-1相当であり、
 * 日本語（マルチバイト文字）を正しく扱えません。
 * ここでTextEncoderを用いてUTF-8エンコードを行うようにグローバルに上書きします。
 *
 * 重要: 他のファイルからは 'qrcode-generator' を直接インポートせず、
 * 必ず createQrSvg (@/utils/qrcode) を使用してください。
 */
qrcode.stringToBytes = (s: string) => {
  return [...new TextEncoder().encode(s)];
};

/** QRコードのエラー訂正レベル（L: 7% 〜 H: 30% の冗長度）。 */
export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H';

/**
 * テキストとエラー訂正レベルを受け取り、QRコードのSVG文字列を返す。
 * 'qrcode-generator' の直接 import を他ファイルに持ち込まないための窓口関数。
 */
export function createQrSvg(text: string, level: QrErrorLevel): string {
  const qr = qrcode(0, level);
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ scalable: true });
}

/** PNG 書き出し時の QR コードの最小辺（CSS px。svgContentToPngBlob の Retina x2 で実ピクセルはこの 2 倍以上になる）。 */
export const QR_PNG_MIN_SIZE = 256;

/**
 * createQrSvg の出力（viewBox のみで width/height を持たない）に、
 * viewBox の整数倍の width/height を付ける。PNG 変換（svgContentToPngBlob）は
 * width/height 属性を必須とするため、その前段で使う。
 *
 * 辺の長さを viewBox の整数倍にすると、1 モジュールが常に整数ピクセルで描かれ、
 * セルの境界が灰色に滲まない（リーダーの二値化で読み違えにくくする）。
 * 例: viewBox 58 → 58 × 5 = 290px（PNG は 580px）。
 */
export function withQrPixelSize(svg: string, minSize = QR_PNG_MIN_SIZE): string {
  const m = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  if (!m) throw new Error('QR コードの SVG に viewBox がありません');
  const units = parseInt(m[1], 10);
  const scale = Math.max(1, Math.ceil(minSize / units));
  const size = units * scale;
  return svg.replace(/<svg\b/, `<svg width="${size}" height="${size}"`);
}
