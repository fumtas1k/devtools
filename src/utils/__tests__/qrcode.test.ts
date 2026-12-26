import { describe, it, expect } from 'vitest';
import { createQrSvg, withQrPixelSize, QR_PNG_MIN_SIZE } from '@/utils/qrcode';

// stringToBytes の UTF-8 上書きは qrcode.ts モジュール内部で適用される。
describe('createQrSvg', () => {
  // --- スモークテスト: 各種入力で SVG 生成が throw せず完了することのみ確認 ---
  // 注意: これらは「生成できる」ことの確認であり、UTF-8 パッチの回帰検知ではない。
  // パッチを外しても <svg> 自体は生成される（latin1 切り詰めで別データの QR になるだけ）ため、
  // toContain('<svg') では回帰を検知できない。回帰検知は下の専用テストが担う。
  it('ASCII テキスト（"ABC"）から SVG 文字列を生成できる', () => {
    const svg = createQrSvg('ABC', 'M');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  it('日本語テキスト（"こんにちは"）から SVG 文字列を生成できる', () => {
    const svg = createQrSvg('こんにちは', 'M');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  it('絵文字（"🚀"）から SVG 文字列を生成できる', () => {
    const svg = createQrSvg('🚀', 'M');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  it.each(['L', 'Q', 'H'] as const)('エラー訂正レベル %s で SVG を生成できる', (level) => {
    const svg = createQrSvg('test', level);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  // --- UTF-8 パッチの回帰検知（パッチが外れると実際に fail する）---
  it('UTF-8 パッチ回帰検知: マルチバイト文字が latin1 に切り詰められていない', () => {
    // qrcode-generator のデフォルト stringToBytes は char code を & 0xFF する latin1 実装。
    // その場合 'あ'(U+3042) は 0x3042 & 0xFF = 0x42 = 'B' に化け、createQrSvg('あ') は
    // createQrSvg('B') と同一 SVG になる。UTF-8 パッチ適用下では 'あ' は [227,129,130] と
    // なり 'B' とは異なる QR になる。パッチが外れると下記 2 つが一致して fail する。
    expect(createQrSvg('あ', 'M')).not.toBe(createQrSvg('B', 'M'));
  });
});

describe('withQrPixelSize', () => {
  // svgContentToPngBlob は最初に現れる width="N" height="N"（数値）で canvas 寸法を決める。
  const sizeOf = (svg: string) => {
    const m = svg.match(/width="(\d+)" height="(\d+)"/);
    return m ? { w: parseInt(m[1], 10), h: parseInt(m[2], 10) } : null;
  };
  const viewBoxOf = (svg: string) => parseInt(svg.match(/viewBox="0 0 (\d+)/)![1], 10);

  it('createQrSvg の出力はそのままでは svgContentToPngBlob が読める width/height を持たない（陽性対照）', () => {
    expect(sizeOf(createQrSvg('ABC', 'M'))).toBeNull();
  });

  it('viewBox の整数倍で、最小サイズ以上の正方形の width/height を付ける', () => {
    const svg = createQrSvg('ABC', 'M');
    const units = viewBoxOf(svg);
    const size = sizeOf(withQrPixelSize(svg));
    expect(size).not.toBeNull();
    expect(size!.w).toBe(size!.h);
    expect(size!.w % units).toBe(0);
    expect(size!.w).toBeGreaterThanOrEqual(QR_PNG_MIN_SIZE);
    // 必要以上に大きくしない（倍率は最小サイズを満たす最小の整数）
    expect(size!.w - units).toBeLessThan(QR_PNG_MIN_SIZE);
  });

  it('viewBox が最小サイズを超える大きな QR では倍率 1（viewBox と同じ寸法）にする', () => {
    const svg = createQrSvg('x'.repeat(1500), 'L');
    const units = viewBoxOf(svg);
    expect(units).toBeGreaterThan(QR_PNG_MIN_SIZE);
    expect(sizeOf(withQrPixelSize(svg))).toEqual({ w: units, h: units });
  });

  it('role / title を注入した SVG（QRコード生成ツールの表示用）でも寸法を付けられる', () => {
    const svg = createQrSvg('ABC', 'M').replace(
      /<svg([^>]*)>/,
      '<svg$1 role="img"><title>QRコード: ABC</title>'
    );
    const out = withQrPixelSize(svg);
    expect(sizeOf(out)).not.toBeNull();
    expect(out).toContain('<title>QRコード: ABC</title>');
  });

  it('viewBox が無い SVG では throw する', () => {
    expect(() => withQrPixelSize('<svg width="10"></svg>')).toThrow(/viewBox/);
  });
});
