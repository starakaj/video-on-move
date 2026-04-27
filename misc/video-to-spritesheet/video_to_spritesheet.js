#!/usr/bin/env node

import fs from "fs";
import { spawn, spawnSync } from "child_process";
import yargs from "yargs";

const argv = yargs(process.argv.slice(2))
  .demandCommand(2)
  .option("threshold", { type: "number", default: 128, describe: "Fixed luminance threshold (0-255); ignored if --no-otsu not set" })
  .option("fps", { type: "number" })
  .option("debugFrame", { type: "number" })
  .option("otsu",     { type: "boolean", default: true,  describe: "Per-frame Otsu thresholding (disable: --no-otsu)" })
  .option("dither",   { type: "boolean", default: true,  describe: "Floyd-Steinberg dithering (disable: --no-dither)" })
  .option("preprocess", { type: "boolean", default: true, describe: "FFmpeg preprocessing: normalize + unsharp + lanczos (disable: --no-preprocess)" })
  .option("blackPoint", { type: "number", default: 0, describe: "Crush luminance below this value to pure black before dithering (0-255)" })
  .option("whitePoint", { type: "number", default: 255, describe: "Crush luminance above this value to pure white before dithering (0-255)" })
  .parse();

const [inputPath, outputPath] = argv._;

const TARGET_W = 128;
const TARGET_H = 64;
const BYTES_PER_FRAME = (TARGET_W * TARGET_H) / 8;

// --- Otsu threshold computation ---
function otsuThreshold(rgb) {
  const hist = new Int32Array(256);
  const n = rgb.length / 3;
  for (let i = 0; i < rgb.length; i += 3) {
    const lum = (0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]) | 0;
    hist[lum]++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, max = 0, threshold = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const variance = wB * wF * (mB - mF) ** 2;
    if (variance > max) { max = variance; threshold = t; }
  }
  return threshold;
}

// --- Build luminance buffer with black/white point clamping ---
function buildLum(rgb) {
  const lum = new Float32Array(TARGET_W * TARGET_H);
  const { blackPoint: bp, whitePoint: wp } = argv;
  const range = wp - bp;
  for (let i = 0; i < lum.length; i++) {
    const raw = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
    lum[i] = range > 0 ? Math.max(0, Math.min(255, (raw - bp) / range * 255)) : raw;
  }
  return lum;
}

// --- Hard threshold pack ---
function packBinaryFrame(rgb, threshold) {
  const out = Buffer.alloc(BYTES_PER_FRAME);
  let byteIndex = 0, bitIndex = 7, cur = 0;
  const lum = buildLum(rgb);
  for (let i = 0; i < lum.length; i++) {
    const bit = lum[i] >= threshold ? 1 : 0;
    cur |= bit << bitIndex--;
    if (bitIndex < 0) { out[byteIndex++] = cur; cur = 0; bitIndex = 7; }
  }
  return out;
}

// --- Floyd-Steinberg dithered pack ---
function packBinaryFrameDithered(rgb, threshold) {
  const out = Buffer.alloc(BYTES_PER_FRAME);
  const lum = buildLum(rgb);
  for (let y = 0; y < TARGET_H; y++) {
    for (let x = 0; x < TARGET_W; x++) {
      const idx = y * TARGET_W + x;
      const old = lum[idx];
      const bit = old >= threshold ? 1 : 0;
      const err = old - (bit ? 255 : 0);
      if (x + 1 < TARGET_W)  lum[idx + 1]            += err * 7 / 16;
      if (y + 1 < TARGET_H) {
        if (x > 0)            lum[idx + TARGET_W - 1] += err * 3 / 16;
                              lum[idx + TARGET_W]      += err * 5 / 16;
        if (x + 1 < TARGET_W) lum[idx + TARGET_W + 1] += err * 1 / 16;
      }
      const byteIdx = (y * TARGET_W + x) >> 3;
      const bitPos  = 7 - ((y * TARGET_W + x) & 7);
      if (bit) out[byteIdx] |= 1 << bitPos;
    }
  }
  return out;
}

function processFrame(rgb) {
  const threshold = argv.otsu ? otsuThreshold(rgb) : argv.threshold;
  return argv.dither
    ? packBinaryFrameDithered(rgb, threshold)
    : packBinaryFrame(rgb, threshold);
}

// --- FFmpeg filter chain ---
function buildVf() {
  const filters = [];
  if (argv.preprocess) {
    filters.push("normalize", "unsharp=5:5:1.2:5:5:0");
  }
  const scaleFlags = argv.preprocess ? "lanczos" : "neighbor";
  filters.push(`scale=${TARGET_W}:${TARGET_H}:flags=${scaleFlags}`, "format=rgb24");
  return filters.join(",");
}

function ffmpegArgs(singleFrame = false, seekTime = 0) {
  const args = ["-i", inputPath];
  if (singleFrame && seekTime) args.push("-ss", String(seekTime));
  if (singleFrame) args.push("-frames:v", "1");
  if (argv.fps) args.push("-r", String(argv.fps));
  args.push("-vf", buildVf(), "-f", "rawvideo", "-vsync", "0", "-");
  return args;
}

// --- BMP writer ---
function writeBmp1Bit(path, width, height, rowsTopToBottom) {
  const rowBytes = Math.ceil(width / 8);
  const paddedRowBytes = Math.ceil(rowBytes / 4) * 4;
  const pixelDataSize = paddedRowBytes * height;
  const headerSize = 14 + 40 + 8;
  const fileSize = headerSize + pixelDataSize;
  const buf = Buffer.alloc(fileSize);
  let o = 0;

  buf.write("BM", o); o += 2;
  buf.writeUInt32LE(fileSize, o); o += 4;
  buf.writeUInt32LE(0, o); o += 4;
  buf.writeUInt32LE(headerSize, o); o += 4;
  buf.writeUInt32LE(40, o); o += 4;
  buf.writeInt32LE(width, o); o += 4;
  buf.writeInt32LE(height, o); o += 4;
  buf.writeUInt16LE(1, o); o += 2;
  buf.writeUInt16LE(1, o); o += 2;
  buf.writeUInt32LE(0, o); o += 4;
  buf.writeUInt32LE(pixelDataSize, o); o += 4;
  buf.writeInt32LE(2835, o); o += 4;
  buf.writeInt32LE(2835, o); o += 4;
  buf.writeUInt32LE(2, o); o += 4;
  buf.writeUInt32LE(0, o); o += 4;
  buf.writeUInt32LE(0x00000000, o); o += 4;
  buf.writeUInt32LE(0x00FFFFFF, o); o += 4;

  let dst = headerSize;
  for (let y = height - 1; y >= 0; y--) {
    const row = rowsTopToBottom.subarray(y * rowBytes, y * rowBytes + rowBytes);
    row.copy(buf, dst); dst += rowBytes;
    buf.fill(0, dst, dst + (paddedRowBytes - rowBytes));
    dst += paddedRowBytes - rowBytes;
  }

  fs.writeFileSync(path, buf);
}

// --- Debug single frame ---
async function writeDebugBmp() {
  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    inputPath
  ], { encoding: "utf8" });

  const duration = parseFloat(probe.stdout.trim());
  const pos = Math.min(Math.max(argv.debugFrame, 0), 1);
  const seekTime = duration * pos;
  const ffmpeg = spawnSync("ffmpeg", ffmpegArgs(true, seekTime));

  if (ffmpeg.status !== 0) {
    console.error(ffmpeg.stderr.toString());
    throw new Error("ffmpeg failed extracting debug frame");
  }

  const rawFrame = ffmpeg.stdout;
  if (rawFrame.length !== TARGET_W * TARGET_H * 3)
    throw new Error(`Unexpected frame size: got ${rawFrame.length}, expected ${TARGET_W * TARGET_H * 3}`);

  writeBmp1Bit(outputPath, TARGET_W, TARGET_H, processFrame(rawFrame));
  console.log("Wrote debug BMP:", outputPath);
  logFlags();
}

// --- Full spritesheet ---
async function writeSpritesheetBmp() {
  const ffmpeg = spawn("ffmpeg", ffmpegArgs(), { stdio: ["ignore", "pipe", "inherit"] });
  const FRAME_SIZE = TARGET_W * TARGET_H * 3;
  let buf = Buffer.alloc(0);
  const frames = [];

  for await (const chunk of ffmpeg.stdout) {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= FRAME_SIZE) {
      frames.push(processFrame(buf.subarray(0, FRAME_SIZE)));
      buf = buf.subarray(FRAME_SIZE);
    }
  }

  if (frames.length === 0) throw new Error("No frames extracted");

  writeBmp1Bit(outputPath, TARGET_W, TARGET_H * frames.length, Buffer.concat(frames));
  console.log(`Wrote spritesheet BMP: ${frames.length} frames`);
  logFlags();
}

function logFlags() {
  console.log(`  otsu=${argv.otsu}  dither=${argv.dither}  preprocess=${argv.preprocess}` +
    (!argv.otsu ? `  threshold=${argv.threshold}` : "") +
    (argv.blackPoint ? `  blackPoint=${argv.blackPoint}` : "") +
    (argv.whitePoint < 255 ? `  whitePoint=${argv.whitePoint}` : ""));
}

async function main() {
  if (argv.debugFrame !== undefined) await writeDebugBmp();
  else await writeSpritesheetBmp();
}

main().catch(e => { console.error(e); process.exit(1); });