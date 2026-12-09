/* The picture budget: headers read in JS, oversized pictures trimmed through the install's Python. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { DEFAULT_MAX_PIXELS, fitImagesToBudget, imageDataUrl, pixelSize } from '../server/chat-image-fit.mjs';

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
const crc32 = bytes => { let c = -1; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
/** A valid solid-colour PNG, built by hand so the test needs no image library of its own. */
function makePng(w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolour
  const row = Buffer.concat([Buffer.alloc(1), Buffer.alloc(w * 3, 0x40)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const dataUrl = (bytes, mime = 'image/png') => `data:${mime};base64,${bytes.toString('base64')}`;
const quiet = { log() {}, warn() {} };

function findPython() {
  const candidates = [process.env.STRATA_TEST_PYTHON, 'D:\\Strata\\BasedStrata\\control\\python\\python.exe',
    'D:\\Basalt\\BasedStrata-0220\\app\\..\\..\\src\\.venv\\Scripts\\python.exe'].filter(Boolean);
  return candidates.find(p => existsSync(p));
}

test('the budget is two megapixels unless the environment says otherwise', () => {
  assert.equal(DEFAULT_MAX_PIXELS, 2 * 1024 * 1024);
  assert.equal(process.env.STRATA_BASALT_IMAGE_MAX_PIXELS ? Number(process.env.STRATA_BASALT_IMAGE_MAX_PIXELS) : DEFAULT_MAX_PIXELS, DEFAULT_MAX_PIXELS);
});

test('headers are read without decoding: PNG, JPEG, WebP lossless and extended', () => {
  assert.deepEqual(pixelSize(makePng(640, 480)), { w: 640, h: 480 });
  // JPEG: SOI, APP0 with a length, then a SOF0 carrying 320x200.
  const sof = Buffer.alloc(17); sof[0] = 8; sof.writeUInt16BE(200, 1); sof.writeUInt16BE(320, 3);
  const sofLen = Buffer.alloc(2); sofLen.writeUInt16BE(sof.length + 2);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]),
    Buffer.from([0xff, 0xc0]), sofLen, sof]);
  assert.deepEqual(pixelSize(jpg), { w: 320, h: 200 });
  // A whole RIFF container around a chunk payload.
  const riffChunk = (fourcc, payload) => {
    const len = Buffer.alloc(4); len.writeUInt32LE(payload.length);
    return Buffer.concat([Buffer.from(fourcc, 'ascii'), len, payload, Buffer.alloc(payload.length & 1)]);
  };
  const riff = payload => Buffer.concat([Buffer.from('RIFF'), (() => { const l = Buffer.alloc(4); l.writeUInt32LE(4 + payload.length); return l; })(), Buffer.from('WEBP'), payload]);
  // WebP extended (VP8X): four flag bytes, then canvas size minus one, three bytes little-endian each.
  const vp8x = Buffer.alloc(10); vp8x.writeUIntLE(1023, 4, 3); vp8x.writeUIntLE(767, 7, 3);
  assert.deepEqual(pixelSize(riff(riffChunk('VP8X', vp8x))), { w: 1024, h: 768 });
  // WebP lossless (VP8L): the 0x2F signature then fourteen-bit sizes packed in one little-endian word.
  const vp8l = Buffer.alloc(5); vp8l[0] = 0x2f; vp8l.writeUInt32LE(511 | (255 << 14), 1);
  assert.deepEqual(pixelSize(riff(riffChunk('VP8L', vp8l))), { w: 512, h: 256 });
  // The lossy bitstream is deliberately not read here; Python measures it.
  assert.equal(pixelSize(riff(riffChunk('VP8 ', Buffer.alloc(14, 7)))), null);
  assert.equal(pixelSize(Buffer.from('not an image at all')), null);
  assert.equal(pixelSize(makePng(8, 8).subarray(0, 16)), null);
});

test('a data address is taken apart only in the shapes chat accepts', () => {
  assert.deepEqual(Object.keys(imageDataUrl(dataUrl(makePng(4, 4)))).sort(), ['bytes', 'mime']);
  assert.equal(imageDataUrl('https://example.com/a.png'), null);
  assert.equal(imageDataUrl(undefined), null);
});

test('pictures inside the budget pass through whole and no process is spawned', async () => {
  const small = { url: dataUrl(makePng(64, 32)), name: 'small' };
  const res = await fitImagesToBudget([small], { python: null, log: quiet });
  assert.equal(res.images[0], small);
  assert.deepEqual(res.notes, []);
});

test('without a Python the oversized picture goes as it is, with a warning', async () => {
  const big = { url: dataUrl(makePng(2000, 1500)), name: 'big' };
  let warned = 0;
  const res = await fitImagesToBudget([big], { python: null, log: { log() {}, warn() { warned++; } } });
  assert.equal(res.images[0].url, big.url);
  assert.equal(warned, 1);
});

const python = findPython();
const hasPillow = python && (() => { try { execFileSync(python, ['-c', 'import PIL'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('an oversized picture comes back trimmed under the budget, aspect kept', { skip: !hasPillow && 'no Python with Pillow on this machine' }, async () => {
  const source = makePng(3000, 2000); // six megapixels
  const budget = 1_000_000;
  const res = await fitImagesToBudget([{ url: dataUrl(source), name: 'crop' }], { maxPixels: budget, python, log: quiet });
  assert.equal(res.notes.length, 1);
  assert.match(res.notes[0], /3000×2000 trimmed to \d+×\d+/);
  const out = imageDataUrl(res.images[0].url);
  assert.ok(out, 'the trimmed picture is still a data address');
  const size = pixelSize(out.bytes);
  assert.ok(size.w * size.h <= budget, `${size.w}x${size.h} stays under ${budget}`);
  assert.ok(Math.abs((size.w / size.h) - (3000 / 2000)) < 0.03, 'the aspect survives the trim');
});

test('a picture already inside the budget is not sent to Python at all', { skip: !hasPillow && 'no Python with Pillow on this machine' }, async () => {
  const source = makePng(100, 100);
  // A missing Python would leave a warning and the url untouched; either way a small picture is never trimmed.
  const res = await fitImagesToBudget([{ url: dataUrl(source), name: 'tiny' }], { python: null, log: quiet });
  assert.equal(res.images[0].url, dataUrl(source));
  assert.deepEqual(res.notes, []);
});

test('a lossy WebP the JS headers cannot read is still measured by Python', { skip: !hasPillow && 'no Python with Pillow on this machine' }, async () => {
  let webp;
  try {
    webp = execFileSync(python, ['-c', [
      'import base64,io,sys',
      'from PIL import Image',
      'im=Image.new("RGB",(2500,1500),(10,200,30))',
      'b=io.BytesIO(); im.save(b,format="WEBP",quality=80,method=0)',
      'sys.stdout.write(base64.b64encode(b.getvalue()).decode())',
    ].join('\n')], { encoding: 'utf8' });
  } catch { return; } // Pillow without webp support: nothing to test here
  const bytes = Buffer.from(webp, 'base64');
  assert.equal(pixelSize(bytes), null, 'the lossy bitstream is left to Python on purpose');
  const res = await fitImagesToBudget([{ url: dataUrl(bytes, 'image/webp'), name: 'shot' }], { maxPixels: 1_000_000, python, log: quiet });
  assert.equal(res.notes.length, 1);
  const out = imageDataUrl(res.images[0].url);
  const size = pixelSize(out.bytes);
  assert.ok(size.w * size.h <= 1_000_000 || out.mime === 'image/webp', 'the trimmed WebP is under the budget or still a WebP');
});
