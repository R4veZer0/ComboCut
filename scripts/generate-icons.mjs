import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const FFMPEG = path.join(ROOT_DIR, 'bin', 'ffmpeg.exe');
const BUILD_RES = path.join(ROOT_DIR, 'build-resources');
const CLIENT_PUBLIC = path.join(ROOT_DIR, 'client', 'public');

const SOURCE_CANDIDATES = [
  path.join(BUILD_RES, 'icon-source.png'),
  path.join(BUILD_RES, 'icon-source.jpeg'),
  path.join(BUILD_RES, 'icon-source.jpg'),
];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(rgba, width, height) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function applySquircleAlphaMask(rgba, size) {
  const out = Buffer.from(rgba);
  const r = size * 0.19;
  const cxMax = size - r;
  const cyMax = size - r;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      if (x < r) dx = r - x;
      else if (x > cxMax) dx = x - cxMax;
      if (y < r) dy = r - y;
      else if (y > cyMax) dy = y - cyMax;

      if (dx > 0 && dy > 0) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4 + 3;
        if (dist > r + 0.75) {
          out[idx] = 0;
        } else if (dist > r - 0.75) {
          const factor = Math.max(0, Math.min(1, (r + 0.75 - dist) / 1.5));
          out[idx] = Math.round(out[idx] * factor);
        }
      }
    }
  }
  return out;
}

function extractResizedRgba(sourcePath, size) {
  const raw = execFileSync(
    FFMPEG,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      sourcePath,
      '-vf',
      `scale=${size}:${size}:flags=lanczos`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      'pipe:1',
    ],
    { maxBuffer: size * size * 4 + 65536, windowsHide: true },
  );
  if (raw.length < size * size * 4) {
    throw new Error(`FFmpeg returned ${raw.length} bytes for ${size}x${size}`);
  }
  return applySquircleAlphaMask(raw.subarray(0, size * size * 4), size);
}

function buildMultiResIco(frames) {
  const count = frames.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICON
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.png)]);
}

function main() {
  const sourcePath = SOURCE_CANDIDATES.find((p) => fs.existsSync(p));
  if (!sourcePath) {
    throw new Error('No build-resources/icon-source.(png|jpeg|jpg) found');
  }
  if (!fs.existsSync(FFMPEG)) {
    throw new Error(`ffmpeg.exe not found at ${FFMPEG}`);
  }

  fs.mkdirSync(BUILD_RES, { recursive: true });
  fs.mkdirSync(CLIENT_PUBLIC, { recursive: true });

  const icon512Png = encodeRgbaPng(extractResizedRgba(sourcePath, 512), 512, 512);
  fs.writeFileSync(path.join(BUILD_RES, 'icon.png'), icon512Png);

  const tray32Png = encodeRgbaPng(extractResizedRgba(sourcePath, 32), 32, 32);
  fs.writeFileSync(path.join(BUILD_RES, 'tray-icon.png'), tray32Png);

  const logo128Png = encodeRgbaPng(extractResizedRgba(sourcePath, 128), 128, 128);
  fs.writeFileSync(path.join(CLIENT_PUBLIC, 'logo.png'), logo128Png);

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoFrames = icoSizes.map((size) => ({
    size,
    png: encodeRgbaPng(extractResizedRgba(sourcePath, size), size, size),
  }));
  const icoBuf = buildMultiResIco(icoFrames);
  fs.writeFileSync(path.join(BUILD_RES, 'icon.ico'), icoBuf);

  console.log(
    `[generate-icons] Generated icon.png (512px), tray-icon.png (32px), client/public/logo.png (128px), and icon.ico (${icoSizes.join(', ')}px, ${icoBuf.length} bytes)`,
  );
}

main();
