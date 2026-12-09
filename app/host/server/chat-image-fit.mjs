/**
 * The picture budget for Basalt's in-engine vision.
 *
 * `--vision dynamic` reads a picture by borrowing expert-cache slots sized after the image it encodes
 * (Basalt docs, models/qwen4-35b-a3b.md: the encoder "borrows expert-cache slots for the size of the image
 * it reads"). A long conversation keeps most of those slots for itself, so a huge screenshot can ask for
 * one slot more than the engine is willing to lend and the request dies with a 400. Pictures that stay
 * small never reach that wall: this module trims the oversized ones — aspect kept — before the turn starts,
 * using the Pillow that ships with the install's Python. Small pictures pass through untouched and no
 * process is spawned for them.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

/** Two megapixels: a full-HD screenshot (2 073 600) passes whole, a 4K one comes back at half scale. */
export const DEFAULT_MAX_PIXELS = Number(process.env.STRATA_BASALT_IMAGE_MAX_PIXELS) || 2 * 1024 * 1024;

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
/** The engine's own ceiling for one picture; the resize keeps under it so a trimmed file never trips validation. */
const OUTPUT_BYTE_CAP = 6 * 1024 * 1024;

export function imageDataUrl(url) {
  const m = DATA_URL.exec(String(url ?? ''));
  return m ? { mime: `image/${m[1]}`, bytes: Buffer.from(m[2], 'base64') } : null;
}

/** Width and height from the file headers alone. Anything not read cleanly is null, and Python decides it. */
export function pixelSize(bytes) {
  try {
    if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a
        && bytes.readUInt32BE(12) === 0x49484452) {
      return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
    }
    if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let i = 2;
      while (i + 1 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        while (i + 1 < bytes.length && bytes[i + 1] === 0xff) i++;
        if (i + 1 >= bytes.length) break;
        const marker = bytes[i + 1];
        i += 2;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
        if (i + 2 > bytes.length) break;
        const len = bytes.readUInt16BE(i);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return i + 7 <= bytes.length ? { h: bytes.readUInt16BE(i + 3), w: bytes.readUInt16BE(i + 5) } : null;
        }
        if (marker === 0xda) break;
        i += len;
      }
      return null;
    }
    if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
      let i = 12;
      while (i + 8 <= bytes.length) {
        const fourcc = bytes.toString('ascii', i, i + 4);
        const size = bytes.readUInt32LE(i + 4);
        const p = i + 8;
        if (fourcc === 'VP8X' && p + 10 <= bytes.length) {
          return { w: 1 + (bytes[p + 4] | (bytes[p + 5] << 8) | (bytes[p + 6] << 16)),
            h: 1 + (bytes[p + 7] | (bytes[p + 8] << 8) | (bytes[p + 9] << 16)) };
        }
        if (fourcc === 'VP8L' && p + 5 <= bytes.length && bytes[p] === 0x2f) {
          const v = bytes.readUInt32LE(p + 1);
          return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 };
        }
        if (fourcc === 'VP8 ') return null;
        i = p + size + (size & 1);
      }
    }
  } catch { /* a malformed header is just a picture this file cannot read */ }
  return null;
}

/* One Python pass over the candidates: dims for everyone, a resized data URL only for the ones over budget.
 * Orientation is applied before resizing so a re-encoded photo keeps the way it was shown. */
const RESIZE_SCRIPT = `
import sys, json, base64, io, math
from PIL import Image, ImageOps
try:
    Resampling = Image.Resampling.LANCZOS
except AttributeError:
    Resampling = Image.LANCZOS
Image.MAX_IMAGE_PIXELS = None
CAP = 6 * 1024 * 1024
out = []
try:
    data = json.load(sys.stdin)
except Exception:
    data = {}
max_px = int(data.get('maxPixels') or 0) or 2097152
for item in data.get('items', []):
    rec = {'index': item.get('index')}
    try:
        im = Image.open(io.BytesIO(base64.b64decode(item['data'])))
        im.load()
        w, h = im.size
        rec['w'], rec['h'] = w, h
        if w * h <= max_px:
            rec['url'] = None
            out.append(rec)
            continue
        im = ImageOps.exif_transpose(im)
        w, h = im.size
        fmt = item.get('mime') or 'image/png'
        alpha = im.mode in ('RGBA', 'LA', 'PA') or (im.mode == 'P' and 'transparency' in im.info)
        out_fmt = 'image/png' if (fmt == 'image/png' or alpha) else 'image/jpeg'
        def encode(image):
            buf = io.BytesIO()
            if out_fmt == 'image/png':
                image.save(buf, format='PNG')
            else:
                image.convert('RGB').save(buf, format='JPEG', quality=85)
            return buf.getvalue()
        scale = math.sqrt(max_px / float(w * h))
        # truncating (not rounding) keeps the product provably at or under the budget
        cur = (max(1, int(w * scale)), max(1, int(h * scale)))
        raw = None
        for _ in range(4):
            resized = im.resize(cur, Resampling) if cur != (w, h) else im
            raw = encode(resized)
            if len(raw) <= CAP:
                break
            cur = (max(1, int(cur[0] * 0.85)), max(1, int(cur[1] * 0.85)))
        rec['nw'], rec['nh'] = cur
        rec['url'] = 'data:' + out_fmt + ';base64,' + base64.b64encode(raw).decode('ascii')
    except Exception:
        rec['url'] = None
    out.append(rec)
sys.stdout.write(json.dumps(out))
`;

/**
 * The pictures with a new url where one was too big, and a line per change. Without a usable Python the
 * originals go through unchanged — the engine then answers as it may.
 */
export async function fitImagesToBudget(images, { maxPixels = DEFAULT_MAX_PIXELS, python = null, log = console } = {}) {
  if (!Array.isArray(images) || !images.length) return { images: Array.isArray(images) ? images : [], notes: [] };
  const candidates = [];
  for (let index = 0; index < images.length; index++) {
    const part = imageDataUrl(images[index]?.url);
    if (!part) continue;
    const size = pixelSize(part.bytes);
    if (size && size.w > 0 && size.h > 0 && size.w * size.h <= maxPixels) continue;
    candidates.push({ index, mime: part.mime, data: part.bytes.toString('base64'), known: !!size });
  }
  if (!candidates.length) return { images, notes: [] };
  const sendable = candidates.filter(c => c.data);
  if (!python || !existsSync(python)) {
    log.warn?.(`[basalt-vision] ${sendable.length} picture(s) may exceed the ${maxPixels}-pixel budget, but no Python was found to trim them; sending them as they are.`);
    return { images, notes: [] };
  }
  const answered = await new Promise(resolve => {
    let child;
    try {
      child = spawn(python, ['-c', RESIZE_SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } });
    } catch { return resolve(null); }
    let stdout = '', stderr = '', settled = false;
    const done = value => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } done(null); }, 60000);
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > 96 * 1024 * 1024) { try { child.kill(); } catch { } done(null); } });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', () => done(null));
    child.on('close', code => {
      if (code !== 0) { log.warn?.(`[basalt-vision] the picture trimmer failed (exit ${code}): ${stderr.trim().slice(0, 200)}`); return done(null); }
      try { return done(JSON.parse(stdout)); } catch { return done(null); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ maxPixels, items: sendable.map(({ index, mime, data }) => ({ index, mime, data })) }));
  });
  if (!Array.isArray(answered)) return { images, notes: [] };
  const next = [...images];
  const notes = [];
  for (const rec of answered) {
    const original = images[rec?.index];
    if (!original || typeof rec.url !== 'string' || !rec.url) continue;
    next[rec.index] = { ...original, url: rec.url };
    notes.push(`${String(original.name ?? 'Picture').slice(0, 80)}: ${rec.w}×${rec.h} trimmed to ${rec.nw}×${rec.nh} to fit the ${maxPixels}-pixel vision budget`);
  }
  for (const note of notes) log.log(`[basalt-vision] ${note}`);
  return { images: next, notes };
}
