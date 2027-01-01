// @vitest-environment node
/** Which moments of a GIF Otto looks at. */
import sharp from "sharp";
import { expect, test } from "vitest";
import { momentsOf } from "./gifs";
import { GIF_MOMENTS } from "./lib/media";

const [width, height] = [96, 54];

/** A GIF with 100 ms frames, where `paint` picks each frame's shade and whether a caption shows. */
async function gif(frames: number, paint: (frame: number) => { shade: number; caption?: boolean }) {
  const pixels = Buffer.concat(
    Array.from({ length: frames }, (_, i) => {
      const { shade, caption } = paint(i);
      return Buffer.from(Array.from({ length: width * height }, (_, p) => (caption && p > width * 40 ? 0 : shade)));
    }),
  );
  return await sharp(pixels, { raw: { width, height: height * frames, channels: 1, pageHeight: height } })
    .webp({ lossless: true, delay: Array(frames).fill(100) })
    .toBuffer();
}
const times = ({ moments }: Awaited<ReturnType<typeof momentsOf>>) => moments.map(({ at }) => at);

test("a caption that flashes by after a blank start is one of the moments", async () => {
  const look = await momentsOf(await gif(40, (i) => ({ shade: 250 - (i % 2), caption: i === 30 })));
  expect(times(look)).toEqual([0, 3]);
  expect(look).toMatchObject({ seconds: 4, cutShort: false });
});

test("a busy GIF gives a limited number of moments, in playing order", async () => {
  const at = times(await momentsOf(await gif(50, (i) => ({ shade: (i * 97) % 250 }))));
  expect(at).toHaveLength(GIF_MOMENTS.max);
  expect(at).toEqual([...at].sort((a, b) => a - b));
});

test("a GIF that doesn't move is one picture", async () => {
  expect(times(await momentsOf(await gif(1, () => ({ shade: 90 }))))).toEqual([0]);
  expect(times(await momentsOf(await gif(12, (i) => ({ shade: 90 + (i % 2) }))))).toEqual([0]);
});

test("only the start of a very long GIF is read, and it says so", async () => {
  const look = await momentsOf(await gif(GIF_MOMENTS.frames + 20, (i) => ({ shade: i < 310 ? 20 + (i % 200) : 250 })));
  expect(look).toMatchObject({ seconds: 30, cutShort: true });
  expect(Math.max(...times(look))).toBeLessThan(30);
});

test("frames smeared by motion don't crowd out the ones that can be made out", async () => {
  const stripes = (i: number) => Buffer.from(Array.from({ length: width * height }, (_, p) => ((p + i) % 8 < 4 ? 0 : 250)));
  const smear = (i: number) => Buffer.alloc(width * height, 20 + i * 20);
  const pixels = Buffer.concat(Array.from({ length: 20 }, (_, i) => (i < 12 ? stripes(i) : smear(i - 12))));
  const smeared = await sharp(pixels, { raw: { width, height: height * 20, channels: 1, pageHeight: height } })
    .webp({ lossless: true, delay: Array(20).fill(100) })
    .toBuffer();
  expect(Math.max(...times(await momentsOf(smeared)))).toBeLessThan(1.2);
});
