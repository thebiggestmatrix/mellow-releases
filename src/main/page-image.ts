import { nativeImage } from 'electron';

const step = 4_000;
const mostPixels = 60_000_000;
export const longestUnroll = 40_000;

export const unrollCode = `(async () => {
  const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
  const { scrollX, scrollY } = window;
  for (let top = 0; top < Math.min(document.documentElement.scrollHeight, ${longestUnroll}); top += Math.max(innerHeight, 200)) {
    scrollTo({ top, behavior: 'instant' });
    await wait(50);
  }
  const loading = [...document.images].filter(({ complete }) => !complete);
  await Promise.race([Promise.all(loading.map((image) => new Promise((resolve) => ['load', 'error'].forEach((name) => image.addEventListener(name, resolve, { once: true }))))), wait(1500)]);
  scrollTo({ left: 0, top: 0, behavior: 'instant' });
  await wait(150);
  return [scrollX, scrollY];
})()`;

export async function pageImage(engine: Electron.Debugger): Promise<{ image: Buffer; isWhole: boolean }> {
  const { contentSize } = await engine.sendCommand('Page.getLayoutMetrics') as { contentSize: { width: number; height: number } };
  const width = Math.min(Math.ceil(contentSize.width), step);
  const height = Math.ceil(contentSize.height);
  const parts: { png: Buffer; bytes: Buffer; width: number; height: number }[] = [];
  let end = height;
  for (let y = 0; y < end; y += step) {
    const clip = { x: 0, y, width, height: Math.min(step, end - y), scale: 1 };
    const { data } = await engine.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip }) as { data: string };
    const png = Buffer.from(data, 'base64');
    const part = nativeImage.createFromBuffer(png);
    if (part.isEmpty()) throw new Error('A part of the page was not captured');
    parts.push({ png, bytes: height > step ? part.toBitmap() : png, ...part.getSize() });
    if (y === 0) end = Math.min(height, Math.max(step, Math.floor((mostPixels / parts[0]!.width) * (clip.height / parts[0]!.height))));
  }
  const { width: wide } = parts[0]!;
  const image = parts.length === 1 ? parts[0]!.png : nativeImage.createFromBitmap(Buffer.concat(parts.map(({ bytes }) => bytes)), { width: wide, height: parts.reduce((sum, part) => sum + part.height, 0) }).toPNG();
  return { image, isWhole: end === height && width >= Math.ceil(contentSize.width) };
}
