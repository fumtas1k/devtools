// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { act } from 'react';
import { SAMPLE_SECRET_BASE32, DEFAULTS, TotpHotpGeneratorTool } from '../TotpHotpGenerator';
import { base32Decode } from '@/utils/totp-hotp';

// TOTP の setInterval tick が async crypto (crypto.subtle) を叩いて RTL テストを汚すのを避けるため、
// totp / hotp のみダミー化する。generateRandomBase32Secret / base32Decode は同期 (getRandomValues /
// 純計算) で crypto.subtle 非依存なので実物を維持する。
vi.mock('@/utils/totp-hotp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/totp-hotp')>();
  return {
    ...actual,
    totp: vi.fn(async () => '000000'),
    hotp: vi.fn(async () => '000000'),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SAMPLE_SECRET_BASE32', () => {
  it('有効な Base32 文字列である（デコード時に throw しない）', () => {
    expect(() => base32Decode(SAMPLE_SECRET_BASE32)).not.toThrow();
  });

  // 陽性対照: RFC 4226 §4 R6 強推奨の 160 bit (= 20 byte) を満たすか検証。
  // ツール自身が「ランダム生成は 160 bit」と謳いつつ、サンプルだけ短い (90 bit 等) に
  // 戻る silent regression を本テストが捕捉して fail させる。
  it('RFC 4226 §4 R6 強推奨の 160 bit (= 20 byte) 以上を満たす', () => {
    expect(base32Decode(SAMPLE_SECRET_BASE32).length).toBeGreaterThanOrEqual(20);
  });
});

describe('DEFAULTS', () => {
  it('アルゴリズムデフォルトは SHA-1（最も広くサポートされる）', () => {
    expect(DEFAULTS.algorithm).toBe('SHA-1');
  });

  it('桁数デフォルトは 6（RFC 4226 標準）', () => {
    expect(DEFAULTS.digits).toBe(6);
  });

  it('周期デフォルトは 30秒（RFC 6238 推奨）', () => {
    expect(DEFAULTS.period).toBe(30);
  });

  it('DEFAULTS でサンプル secret を使って totp を生成できる', async () => {
    // このケースは実物の totp が必要 (モックは固定 '000000' を返すため)。
    // importActual で実装を直接取得して検証する。
    const actual = await vi.importActual<typeof import('@/utils/totp-hotp')>('@/utils/totp-hotp');
    const secretBytes = actual.base32Decode(SAMPLE_SECRET_BASE32);
    const code = await actual.totp(secretBytes, { ...DEFAULTS, timestamp: 1234567890 * 1000 });
    expect(code).toHaveLength(DEFAULTS.digits);
    expect(/^\d+$/.test(code)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// #538: ランダム生成 連打時の re-announce（unmount→remount dance）を守る陽性対照
//
// 本テストは現行の実装メカニズム（rAF dance による announce span の unmount→remount）に
// 意図的に密結合している。「dance を 1 行 setRegenFlash(true) に潰す退行を検知する」のが
// 目的のため。将来 key={nonce} 等で再 announce を保ったままメカニズムを変える正当な
// リファクタを行う場合は、本テストを削除せず「新メカニズムを assert するよう更新」すること。
// ─────────────────────────────────────────────────────────────────────────────
describe('TotpHotpGenerator — ランダム生成 連打の re-announce (#538)', () => {
  // requestAnimationFrame を蓄積式 stub にして決定論的に flush する。
  // 実装の dance は setRegenFlash(false) → rAF(() => setRegenFlash(true)) の順で、
  // 「flash 中の再 click で span が一旦 unmount され、次フレームで remount される」ことが要件。
  function setupRaf() {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    return () => {
      const pending = callbacks.splice(0);
      act(() => {
        pending.forEach((cb) => cb(0));
      });
    };
  }

  const ANNOUNCE = 'シークレットを再生成しました';
  const REGEN_LABEL = 'ランダム生成（新しいシークレット）';

  it('flash 表示中に再 click すると announce span が unmount→remount される', () => {
    const flushRaf = setupRaf();
    render(<TotpHotpGeneratorTool />);

    const regen = screen.getByRole('button', { name: REGEN_LABEL });

    // 1 回目 click: dance は announce を次フレームへ遅延させるため、rAF flush 前は span 未 mount。
    // ← この pre-flush の null check が「announce を即時 mount しない（= 次フレーム遅延）」挙動の
    // 実質的な番人。1 行 setRegenFlash(true) へ退行させると同期 mount するため、退行時はまずここが
    // 最初に FAIL する（次の flush 後に mount されることと合わせて遅延 announce を担保）。
    act(() => {
      fireEvent.click(regen);
    });
    expect(screen.queryByText(ANNOUNCE)).toBeNull();
    flushRaf();
    const firstSpan = screen.getByText(ANNOUNCE);
    expect(firstSpan).toBeTruthy();

    // 2 回目 click（flash 表示中 = 1200ms setTimeout 前）: setRegenFlash(false) で span が一旦消える。
    // 連打時も unmount→remount を経て再 announce されることを担保する（同期実装ではここも消えない）。
    act(() => {
      fireEvent.click(regen);
    });
    expect(screen.queryByText(ANNOUNCE)).toBeNull();

    // 次フレームで再 mount。同一ノードではなく remount されている = SR が再 announce する。
    flushRaf();
    const secondSpan = screen.getByText(ANNOUNCE);
    expect(secondSpan).toBeTruthy();
    expect(secondSpan).not.toBe(firstSpan);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// #1085: otpauth:// URI の読み込みと QR コードの表示
// ─────────────────────────────────────────────────────────────────────────────
describe('TotpHotpGenerator — otpauth URI の読み込みと QR 表示 (#1085)', () => {
  const IMPORT_LABEL = 'otpauth:// URI から読み込む（任意）';

  function importUri(uri: string) {
    fireEvent.change(screen.getByLabelText(IMPORT_LABEL), { target: { value: uri } });
    fireEvent.click(screen.getByRole('button', { name: '読み込む' }));
  }

  it('HOTP の URI を読むとモード・各欄に反映し、URI 欄は空に戻す', () => {
    render(<TotpHotpGeneratorTool />);
    importUri(
      'otpauth://hotp/Corp:bob?secret=JBSWY3DPEHPK3PXP&issuer=Corp&algorithm=SHA256&digits=8&counter=42'
    );

    expect(screen.getByLabelText<HTMLInputElement>('Base32 シークレット').value).toBe(
      'JBSWY3DPEHPK3PXP'
    );
    expect(screen.getByLabelText<HTMLInputElement>('カウンタ').value).toBe('42');
    expect(screen.getByRole('button', { name: 'HOTP' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'SHA-256' }).getAttribute('aria-pressed')).toBe(
      'true'
    );
    expect(screen.getByRole('button', { name: '8桁' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText<HTMLInputElement>('発行者名').value).toBe('Corp');
    expect(screen.getByLabelText<HTMLInputElement>('アカウント').value).toBe('bob');
    // secret を含む URI を入力欄に残さない
    expect(screen.getByLabelText<HTMLInputElement>(IMPORT_LABEL).value).toBe('');
    expect(screen.getByText('URI の内容を各欄に反映しました')).toBeTruthy();
  });

  it('不正な URI はエラーを出し、既存の設定を変えない（陽性対照）', () => {
    render(<TotpHotpGeneratorTool />);
    importUri('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=45');

    expect(screen.getByRole('alert').textContent).toContain('period=45');
    expect(screen.getByLabelText<HTMLInputElement>('Base32 シークレット').value).toBe(
      SAMPLE_SECRET_BASE32
    );
    expect(screen.getByLabelText<HTMLInputElement>(IMPORT_LABEL).value).toContain('period=45');
  });

  it('QR コードは自動で出さず、押したときだけ表示する', () => {
    const { container } = render(<TotpHotpGeneratorTool />);
    importUri('otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example');

    expect(container.querySelector('[data-testid="totp-qr-container"] svg')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'QR コードを表示' }));

    const svg = container.querySelector('[data-testid="totp-qr-container"] svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('role')).toBe('img');
    // 読み上げ名に URI（= secret）を入れない
    expect(svg!.querySelector('title')!.textContent).not.toContain('JBSWY3DPEHPK3PXP');

    fireEvent.click(screen.getByRole('button', { name: 'QR コードを隠す' }));
    expect(container.querySelector('[data-testid="totp-qr-container"] svg')).toBeNull();
  });

  it('URI が作れなくなると QR の表示を解除し、再び作れても自動では出ない', () => {
    const { container } = render(<TotpHotpGeneratorTool />);
    importUri('otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example');
    fireEvent.click(screen.getByRole('button', { name: 'QR コードを表示' }));

    fireEvent.change(screen.getByLabelText('アカウント'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('アカウント'), { target: { value: 'carol' } });
    expect(container.querySelector('[data-testid="totp-qr-container"] svg')).toBeNull();
    expect(screen.getByRole('button', { name: 'QR コードを表示' })).toBeTruthy();
  });

  it('QR 表示中にシークレットが変わると表示を解除する', () => {
    const { container } = render(<TotpHotpGeneratorTool />);
    importUri('otpauth://totp/Example:alice?secret=JBSWY3DPEHPK3PXP&issuer=Example');
    fireEvent.click(screen.getByRole('button', { name: 'QR コードを表示' }));
    expect(container.querySelector('[data-testid="totp-qr-container"] svg')).not.toBeNull();

    fireEvent.change(screen.getByLabelText('Base32 シークレット'), {
      target: { value: SAMPLE_SECRET_BASE32 },
    });
    expect(container.querySelector('[data-testid="totp-qr-container"] svg')).toBeNull();
  });
});
