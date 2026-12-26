// QRコード生成 / QRチケットの PNG ダウンロード E2E で共有するヘルパー（issue #1082）。
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import jsQR from 'jsqr';

/** ダウンロードした PNG をブラウザで画素に戻し、jsQR（Node 側）でデコードする。 */
export async function decodeDownloadedQrPng(page: Page, path: string) {
  const pngBase64 = (await readFile(path)).toString('base64');
  const image = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: Array.from(data) };
  }, pngBase64);
  const decoded = jsQR(Uint8ClampedArray.from(image.data), image.width, image.height);
  return { width: image.width, height: image.height, text: decoded?.data ?? null };
}
