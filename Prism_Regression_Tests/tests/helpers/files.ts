/** Small test files made on the fly: a solid-colour PNG, a long text file with a fact near the end, a CSV. */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf: Buffer) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** A 64x64 PNG of one colour. */
export function solidPng(dir: string, name: string, rgb: [number, number, number], size = 64) {
  fs.mkdirSync(dir, { recursive: true });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const p = path.join(dir, name); fs.writeFileSync(p, png); return p;
}

/** A long plain-text document (`paragraphs` filler paragraphs) with `fact` placed near the end. */
export function textFile(dir: string, name: string, paragraphs: number, fact: string) {
  fs.mkdirSync(dir, { recursive: true });
  const words = ['river', 'market', 'harvest', 'monsoon', 'delta', 'village', 'ledger', 'season', 'bridge', 'lantern'];
  const lines: string[] = [];
  for (let i = 0; i < paragraphs; i++) {
    lines.push(`Section ${i + 1}. ` + Array.from({ length: 12 }, (_, j) => words[(i * 7 + j) % words.length]).join(' ') + '.');
    if (i === Math.floor(paragraphs * 0.93)) lines.push(fact);
  }
  const p = path.join(dir, name); fs.writeFileSync(p, lines.join('\n')); return p;
}

/** Reads the entries of a .docx / .xlsx / .pptx (zip) file: name -> text. */
export function unzipText(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return out;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count && buf.readUInt32LE(p) === 0x02014b50; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    try { out[name] = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8'); } catch { out[name] = ''; }
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

export function csvFile(dir: string, name: string, rows: (string | number)[][]) {
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name); fs.writeFileSync(p, rows.map(r => r.join(',')).join('\n')); return p;
}
