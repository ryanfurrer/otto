"use node";

/**
 * Reads a GIF the way someone watching it would: the moments where the picture
 * changes, in order, so a caption or a punchline near the end isn't missed.
 * Runs in Node because taking a GIF apart needs sharp.
 */
import { v } from "convex/values";
import sharp from "sharp";
import { GIF_MOMENTS } from "./lib/media";
import { internalAction } from "./lib/reportError";

/** Frames are compared as tiny grey squares: enough to notice a caption, and quick for hundreds of them. */
const SQUARE = 48;
/** How far apart two squares are, from 0 to 255, before they count as different moments. */
const DIFFERENT = 4;
/** Blur is judged on a small copy: at full size, compression noise passes for detail. */
const SMALL = 240;
/** A frame with less than this share of the GIF's usual sharpness is a smear. Smears look new, so they'd crowd out what can be seen. */
const SMEARED = 0.5;
/** Behind see-through GIFs: both black and white captions show up on it. */
const BACKDROP = "#808080";
/** What browsers use for a frame that doesn't say how long it lasts. */
const DEFAULT_DELAY_MS = 100;

const difference = (a: Uint8Array, b: Uint8Array) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

/** Which frames can be made out. The first always counts: it's where the GIF starts, even if it fades in. */
function clearFrames(sharpness: number[]) {
  const usual = [...sharpness].sort((a, b) => a - b)[Math.floor(sharpness.length / 2)];
  return sharpness.map((value, i) => i === 0 || value >= usual * SMEARED);
}

/** The first frame, then always the clear one least like any picked so far, until nothing new is left. In playing order. */
function pickMoments(frames: Uint8Array[], clear: boolean[]) {
  const picked = [0];
  const novelty = frames.map((frame, i) => (clear[i] ? difference(frame, frames[0]) : 0));
  while (picked.length < GIF_MOMENTS.max) {
    const newest = novelty.indexOf(Math.max(...novelty));
    if (novelty[newest] < DIFFERENT) break;
    picked.push(newest);
    frames.forEach((frame, i) => (novelty[i] = Math.min(novelty[i], difference(frame, frames[newest]))));
  }
  return picked.sort((a, b) => a - b);
}

/** The GIF is played through only once: picking out a frame by its number would replay it from the start each time. */
export async function momentsOf(gif: Buffer) {
  const { pages: total = 1, delay = [] } = await sharp(gif).metadata();
  const pages = Math.min(total, GIF_MOMENTS.frames);
  const { data, info } = await sharp(gif, { pages }).flatten({ background: BACKDROP }).raw().toBuffer({ resolveWithObject: true });
  const frame = { width: info.width, height: info.height / pages, channels: info.channels };
  const frames = Array.from({ length: pages }, (_, i) => data.subarray((i * data.length) / pages, ((i + 1) * data.length) / pages));
  const looks = await Promise.all(
    frames.map(async (pixels) => {
      const small = await sharp(pixels, { raw: frame }).resize(SMALL, SMALL, { fit: "inside" }).greyscale().png({ compressionLevel: 0 }).toBuffer();
      const [{ sharpness }, square] = await Promise.all([
        sharp(small).stats(),
        sharp(small).resize(SQUARE, SQUARE, { fit: "fill" }).greyscale().raw().toBuffer(),
      ]);
      return { sharpness, square };
    }),
  );
  const clear = clearFrames(looks.map(({ sharpness }) => sharpness));
  const secondsBefore = (index: number) =>
    Array.from({ length: index }, (_, i) => delay[i] || DEFAULT_DELAY_MS).reduce((sum, ms) => sum + ms, 0) / 1000;
  const moments = await Promise.all(
    pickMoments(
      looks.map(({ square }) => square),
      clear,
    ).map(async (index) => ({
      at: secondsBefore(index),
      webp: (await sharp(frames[index], { raw: frame }).webp().toBuffer()).toString("base64"),
    })),
  );
  return { moments, seconds: secondsBefore(pages), cutShort: pages < total };
}

/** The GIF's bytes, or null when Discord's proxy is slow, refuses, or sends too much. */
async function fetchGif(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > GIF_MOMENTS.bytes ? null : Buffer.from(bytes);
  } catch (error) {
    console.warn("Couldn't fetch a GIF", error);
    return null;
  }
}

/** The moments of a GIF on Discord's image proxy. Null when it can't be fetched or is too big. `url` comes from `animatedImageUrl`. */
export const look = internalAction({
  args: { url: v.string() },
  returns: v.union(
    v.null(),
    v.object({ moments: v.array(v.object({ at: v.number(), webp: v.string() })), seconds: v.number(), cutShort: v.boolean() }),
  ),
  handler: async (_ctx, { url }) => {
    const gif = await fetchGif(url);
    return gif && (await momentsOf(gif));
  },
});
