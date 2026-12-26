import { describe, it, expect } from 'vitest';
import {
  encodeBase64,
  decodeBase64,
  pemBlockToBytes,
  bytesToBase64,
  bytesToDataUri,
  decodeBase64ToBytes,
  bytesToUtf8OrNull,
  parseDataUri,
  detectFileType,
  extensionFor,
  formatHexDump,
  decodeBase64Input,
} from '@/utils/base64';

// ────────────────────────────────────────────
// encodeBase64
// ────────────────────────────────────────────
describe('encodeBase64', () => {
  it('ASCII 文字列を標準 Base64 にエンコードできる', () => {
    expect(encodeBase64('Hello, World!', false)).toBe('SGVsbG8sIFdvcmxkIQ==');
  });

  it('ASCII 文字列を URL-safe Base64 にエンコードできる（パディング除去）', () => {
    expect(encodeBase64('Hello, World!', true)).toBe('SGVsbG8sIFdvcmxkIQ');
  });

  it('日本語を標準 Base64 にエンコードできる', () => {
    const result = encodeBase64('こんにちは', false);
    // UTF-8 でエンコードされることを確認（デコードして一致）
    expect(decodeBase64(result, false)).toBe('こんにちは');
  });

  it('URL-safe 文字（+ → - と / → _）に変換される', () => {
    // btoa('>>>') = "Pj4+" (+ を含む), btoa('???') = "Pz8/" (/ を含む)
    // ブラウザ依存なので間接的にテスト
    const encoded = encodeBase64('こんにちは', true);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
  });

  it('空文字列はそのままエンコードできる', () => {
    expect(encodeBase64('', false)).toBe('');
    expect(encodeBase64('', true)).toBe('');
  });
});

// ────────────────────────────────────────────
// decodeBase64
// ────────────────────────────────────────────
describe('decodeBase64', () => {
  it('標準 Base64 をデコードできる', () => {
    expect(decodeBase64('SGVsbG8sIFdvcmxkIQ==', false)).toBe('Hello, World!');
  });

  it('URL-safe Base64（パディングなし）をデコードできる', () => {
    expect(decodeBase64('SGVsbG8sIFdvcmxkIQ', true)).toBe('Hello, World!');
  });

  it('日本語を含む Base64 をデコードできる', () => {
    const encoded = encodeBase64('こんにちは', false);
    expect(decodeBase64(encoded, false)).toBe('こんにちは');
  });

  it('URL-safe でエンコードした文字列をデコードできる', () => {
    const encoded = encodeBase64('日本語テスト', true);
    expect(decodeBase64(encoded, true)).toBe('日本語テスト');
  });

  it('不正な Base64 文字列は「有効なBase64文字列ではありません」エラー', () => {
    expect(() => decodeBase64('!!invalid!!', false)).toThrow('有効なBase64文字列ではありません');
  });

  it('空文字列はそのままデコードできる', () => {
    expect(decodeBase64('', false)).toBe('');
    expect(decodeBase64('', true)).toBe('');
  });

  it('エンコード→デコードのラウンドトリップ（標準）', () => {
    const original = 'テスト文字列 abc123 !@#';
    expect(decodeBase64(encodeBase64(original, false), false)).toBe(original);
  });

  it('エンコード→デコードのラウンドトリップ（URL-safe）', () => {
    const original = 'テスト文字列 abc123 !@#';
    expect(decodeBase64(encodeBase64(original, true), true)).toBe(original);
  });
});

// ────────────────────────────────────────────
// pemBlockToBytes
// ────────────────────────────────────────────
describe('pemBlockToBytes', () => {
  // btoa('hello') = 'aGVsbG8='
  const HELLO_BYTES = [104, 101, 108, 108, 111]; // "hello"
  const HELLO_PEM = `-----BEGIN PUBLIC KEY-----\naGVsbG8=\n-----END PUBLIC KEY-----`;

  it('正常な PEM ブロックをバイト列に変換できる', () => {
    const result = pemBlockToBytes(HELLO_PEM, 'PUBLIC KEY');
    expect(Array.from(result)).toEqual(HELLO_BYTES);
  });

  it('改行なしの PEM（Base64 を連結した形式）も変換できる', () => {
    const pem = `-----BEGIN PUBLIC KEY-----aGVsbG8=-----END PUBLIC KEY-----`;
    const result = pemBlockToBytes(pem, 'PUBLIC KEY');
    expect(Array.from(result)).toEqual(HELLO_BYTES);
  });

  it('ラベルが一致しない場合はエラーを投げる', () => {
    expect(() => pemBlockToBytes(HELLO_PEM, 'PRIVATE KEY')).toThrow(
      'PEM ブロック（PRIVATE KEY）が見つかりません'
    );
  });

  it('ヘッダーのみ（フッターなし）はエラーを投げる', () => {
    const pem = `-----BEGIN PUBLIC KEY-----\naGVsbG8=`;
    expect(() => pemBlockToBytes(pem, 'PUBLIC KEY')).toThrow(
      'PEM ブロック（PUBLIC KEY）が見つかりません'
    );
  });

  it('不正な Base64 は「PEM の Base64 が不正です」エラーを投げる', () => {
    const pem = `-----BEGIN PUBLIC KEY-----\n!!!not-base64!!!\n-----END PUBLIC KEY-----`;
    expect(() => pemBlockToBytes(pem, 'PUBLIC KEY')).toThrow('PEM の Base64 が不正です');
  });

  it('フッターがヘッダーより前に現れる PEM はエラーを投げる', () => {
    const pem = `-----END PUBLIC KEY-----\naGVsbG8=\n-----BEGIN PUBLIC KEY-----`;
    expect(() => pemBlockToBytes(pem, 'PUBLIC KEY')).toThrow(
      'PEM ブロック（PUBLIC KEY）が見つかりません'
    );
  });

  it('PRIVATE KEY ラベルでも同様に変換できる', () => {
    const pem = `-----BEGIN PRIVATE KEY-----\naGVsbG8=\n-----END PRIVATE KEY-----`;
    const result = pemBlockToBytes(pem, 'PRIVATE KEY');
    expect(Array.from(result)).toEqual(HELLO_BYTES);
  });
});

// PNG のシグネチャ（8 バイト）＋ IHDR の長さ欄の先頭
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00];

// ────────────────────────────────────────────
// bytesToBase64 / bytesToDataUri
// ────────────────────────────────────────────
describe('bytesToBase64', () => {
  it('任意のバイト列を標準 Base64 にエンコードできる', () => {
    expect(bytesToBase64(new Uint8Array([0xff, 0xfe, 0x00]), false)).toBe('//4A');
  });

  it('URL-safe ではパディングを除き - と _ を使う', () => {
    expect(bytesToBase64(new Uint8Array([0xff, 0xfe, 0x00]), true)).toBe('__4A');
    expect(bytesToBase64(new Uint8Array([0xfb, 0xff]), true)).toBe('-_8');
  });

  it('分割処理の境界をまたぐ大きなバイト列もデコードで元に戻る', () => {
    const bytes = new Uint8Array(0x8000 * 2 + 5).map((_, i) => i % 256);
    expect(Array.from(decodeBase64ToBytes(bytesToBase64(bytes, false), false))).toEqual(
      Array.from(bytes)
    );
  });
});

describe('bytesToDataUri', () => {
  it('メディアタイプ付きの Data URI を返す（Base64 は標準形式）', () => {
    expect(bytesToDataUri(new Uint8Array([0xff, 0xfe, 0x00]), 'image/png')).toBe(
      'data:image/png;base64,//4A'
    );
  });

  it('メディアタイプが空なら application/octet-stream にする', () => {
    expect(bytesToDataUri(new Uint8Array([0x41]), '')).toBe(
      'data:application/octet-stream;base64,QQ=='
    );
  });
});

// ────────────────────────────────────────────
// decodeBase64ToBytes / bytesToUtf8OrNull
// ────────────────────────────────────────────
describe('decodeBase64ToBytes', () => {
  it('テキストでないデータもバイト列として返す', () => {
    expect(Array.from(decodeBase64ToBytes('//4A', false))).toEqual([0xff, 0xfe, 0x00]);
  });

  it('改行で折り返した Base64 も読める（URL-safe でもパディング補完がずれない）', () => {
    expect(Array.from(decodeBase64ToBytes('SGVs\nbG8', true))).toEqual(
      Array.from(new TextEncoder().encode('Hello'))
    );
    expect(Array.from(decodeBase64ToBytes('SGVs\r\nbG8=', false))).toEqual(
      Array.from(new TextEncoder().encode('Hello'))
    );
  });

  it('全角空白などは不正な文字としてエラーにする', () => {
    expect(() => decodeBase64ToBytes('SGVs\u3000bG8=', false)).toThrow(
      '有効なBase64文字列ではありません'
    );
  });
});

describe('bytesToUtf8OrNull', () => {
  it('UTF-8 として正しければ文字列を返す', () => {
    expect(bytesToUtf8OrNull(new TextEncoder().encode('こんにちは'))).toBe('こんにちは');
  });

  it('UTF-8 として不正なら null を返す', () => {
    expect(bytesToUtf8OrNull(new Uint8Array(PNG_HEAD))).toBeNull();
  });
});

describe('decodeBase64（バイナリ）', () => {
  it('テキストにならないデータは従来どおりエラーにする', () => {
    expect(() => decodeBase64('//4A', false)).toThrow('テキストとして表示できないデータです');
  });
});

// ────────────────────────────────────────────
// parseDataUri
// ────────────────────────────────────────────
describe('parseDataUri', () => {
  it('data: で始まらなければ null', () => {
    expect(parseDataUri('SGVsbG8=')).toBeNull();
  });

  it('メディアタイプと Base64 部分に分ける（パラメータは除き小文字化）', () => {
    expect(parseDataUri('  DATA:Image/PNG;name=a.png;base64,iVBORw0KGgo=  ')).toEqual({
      mime: 'image/png',
      base64: 'iVBORw0KGgo=',
    });
  });

  it('メディアタイプ省略の Data URI も読める', () => {
    expect(parseDataUri('data:;base64,QQ==')).toEqual({ mime: '', base64: 'QQ==' });
  });

  it(';base64 が無い Data URI はエラー', () => {
    expect(() => parseDataUri('data:text/plain,hello')).toThrow('Base64 形式ではない Data URI');
  });

  it('「,」が無い Data URI はエラー', () => {
    expect(() => parseDataUri('data:image/png;base64')).toThrow('「,」がありません');
  });
});

// ────────────────────────────────────────────
// detectFileType / extensionFor
// ────────────────────────────────────────────
describe('detectFileType', () => {
  it.each([
    [PNG_HEAD, 'image/png', true],
    [[0xff, 0xd8, 0xff, 0xe0], 'image/jpeg', true],
    [[0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'image/gif', true],
    [[0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'image/webp', true],
    [[0x25, 0x50, 0x44, 0x46, 0x2d, 0x31], 'application/pdf', false],
    [[0x50, 0x4b, 0x03, 0x04], 'application/zip', false],
    [[0x1f, 0x8b, 0x08], 'application/gzip', false],
  ])('先頭バイトから形式を判定する（%#）', (head, mime, previewable) => {
    const detected = detectFileType(new Uint8Array(head));
    expect(detected?.mime).toBe(mime);
    expect(detected?.previewable).toBe(previewable);
  });

  it('RIFF でも WEBP が続かなければ判定しない（WAV など）', () => {
    const wav = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45];
    expect(detectFileType(new Uint8Array(wav))).toBeNull();
  });

  it('途中で切れた短いバイト列は判定しない', () => {
    expect(detectFileType(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(detectFileType(new Uint8Array([]))).toBeNull();
  });
});

describe('extensionFor', () => {
  it('マジックナンバーの判定を Data URI のメディアタイプより優先する', () => {
    expect(extensionFor(detectFileType(new Uint8Array(PNG_HEAD)), 'image/jpeg')).toBe('png');
  });

  it('判定できなければ固定表でメディアタイプから引く', () => {
    expect(extensionFor(null, 'image/svg+xml')).toBe('svg');
  });

  it('表に無いメディアタイプや入力由来の文字列は bin にする', () => {
    expect(extensionFor(null, 'application/x-evil/../../a')).toBe('bin');
    expect(extensionFor(null, 'toString')).toBe('bin');
    expect(extensionFor(null, null)).toBe('bin');
  });
});

// ────────────────────────────────────────────
// formatHexDump
// ────────────────────────────────────────────
describe('formatHexDump', () => {
  it('オフセット・16 進・ASCII を 1 行に並べる（印字できない文字は .）', () => {
    const bytes = new Uint8Array([...new TextEncoder().encode('Hello'), 0x00, 0xff]);
    expect(formatHexDump(bytes, 4096)).toEqual({
      text: '00000000  48 65 6c 6c 6f 00 ff' + ' '.repeat(30) + '|Hello..|',
      truncated: false,
    });
  });

  it('16 バイトごとに改行し、8 バイト目の後に区切りを入れる', () => {
    const bytes = new Uint8Array(17).map((_, i) => 0x41 + i);
    expect(formatHexDump(bytes, 4096).text.split('\n')).toEqual([
      '00000000  41 42 43 44 45 46 47 48  49 4a 4b 4c 4d 4e 4f 50  |ABCDEFGHIJKLMNOP|',
      '00000010  51' + ' '.repeat(48) + '|Q|',
    ]);
  });

  it('上限を超えた分は表示せず truncated を返す', () => {
    const result = formatHexDump(new Uint8Array(40), 32);
    expect(result.text.split('\n')).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });
});

// ────────────────────────────────────────────
// decodeBase64Input
// ────────────────────────────────────────────
describe('decodeBase64Input', () => {
  const PNG_B64 = bytesToBase64(new Uint8Array(PNG_HEAD), false);

  it('テキストになるデータはテキストを返し meta は null', () => {
    expect(decodeBase64Input('SGVsbG8=', false, 4096)).toEqual({ output: 'Hello', meta: null });
  });

  it('テキストになる Data URI もテキストとして返す', () => {
    expect(decodeBase64Input('data:text/plain;charset=utf-8;base64,SGVsbG8=', false, 4096)).toEqual(
      { output: 'Hello', meta: null }
    );
  });

  it('テキストでないデータは 16 進ダンプとバイト列・推定形式を返す', () => {
    const result = decodeBase64Input(PNG_B64, false, 4096);
    expect(result.output.startsWith('00000000  89 50 4e 47')).toBe(true);
    expect(Array.from(result.meta?.bytes ?? [])).toEqual(PNG_HEAD);
    expect(result.meta?.detected?.mime).toBe('image/png');
    expect(result.meta?.declaredMime).toBeNull();
    expect(result.meta?.truncated).toBe(false);
  });

  it('Data URI のメディアタイプを控える（改行入り・URL-safe 指定でも読める）', () => {
    const wrapped = `data:application/x-custom;base64,${PNG_B64.slice(0, 4)}\n${PNG_B64.slice(4)}`;
    const result = decodeBase64Input(wrapped, true, 4096);
    expect(result.meta?.declaredMime).toBe('application/x-custom');
    expect(Array.from(result.meta?.bytes ?? [])).toEqual(PNG_HEAD);
  });

  it('メディアタイプ省略の Data URI は declaredMime を null にする', () => {
    expect(decodeBase64Input('data:;base64,//4A', false, 4096).meta?.declaredMime).toBeNull();
  });

  it('上限を超えた分は 16 進ダンプを打ち切る', () => {
    const big = bytesToBase64(new Uint8Array(40).fill(0xff), false);
    expect(decodeBase64Input(big, false, 32).meta?.truncated).toBe(true);
  });

  it('UTF-8 として正しくても NUL などの制御文字を含めばバイナリとして扱う', () => {
    expect(decodeBase64Input('AAAA', false, 4096).meta?.bytes.length).toBe(3);
  });

  it('改行・タブ・ESC（ANSI エスケープ）はテキストのまま扱う', () => {
    const text = 'a\tb\r\nc\u001b[31md';
    expect(decodeBase64Input(encodeBase64(text, false), false, 4096)).toEqual({
      output: text,
      meta: null,
    });
  });

  it('空白だけの入力は空の出力にする', () => {
    expect(decodeBase64Input(' \n ', false, 4096)).toEqual({ output: '', meta: null });
  });

  it('中身が空の Data URI はエラー', () => {
    expect(() => decodeBase64Input('data:image/png;base64,', false, 4096)).toThrow(
      'Data URI の中身が空です'
    );
  });

  it('不正な Base64 と ;base64 の無い Data URI はエラー', () => {
    expect(() => decodeBase64Input('!!!', false, 4096)).toThrow('有効なBase64文字列ではありません');
    expect(() => decodeBase64Input('data:text/plain,hello', false, 4096)).toThrow(
      'Base64 形式ではない Data URI'
    );
  });
});
