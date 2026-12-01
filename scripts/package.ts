/**
 * Package the three platform builds into release zips (run after `npm run build:all`).
 * Usage: node scripts/package.ts
 * Outputs: release/paint-train-web.zip, release/paint-train-crazygames.zip, release/paint-train-itch.zip,
 * each with index.html at the zip root.
 *
 * The zip writer is pure Node (node:zlib deflate + CRC-32) so packaging works on any OS without a zip CLI.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

export interface ZipInput {
  /** Path inside the archive, POSIX separators. */
  name: string;
  data: Buffer;
  mtime: Date;
}

export interface ZipEntryInfo {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
}

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** Build a zip archive (deflate, or store when deflate does not help). */
export function createZip(entries: readonly ZipInput[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const deflated = deflateRawSync(entry.data, { level: 9 });
    const useDeflate = deflated.length < entry.data.length;
    const body = useDeflate ? deflated : entry.data;
    const method = useDeflate ? 8 : 0;
    const { time, date } = dosDateTime(entry.mtime);
    const flags = 0x0800; // UTF-8 file names

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, body);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(0x0314, 4); // made by: Unix, spec 2.0
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(flags, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(time, 12);
    header.writeUInt16LE(date, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(entry.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt16LE(0, 30); // extra length
    header.writeUInt16LE(0, 32); // comment length
    header.writeUInt16LE(0, 34); // disk number
    header.writeUInt16LE(0, 36); // internal attributes
    header.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attributes: regular file rw-r--r--
    header.writeUInt32LE(offset, 42);
    central.push(header, name);

    offset += local.length + name.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, centralBuf, end]);
}

/** Read the central directory of a zip archive (used to verify what was written). */
export function listZip(zip: Buffer): ZipEntryInfo[] {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a zip archive');
  const count = zip.readUInt16LE(eocd + 10);
  let pos = zip.readUInt32LE(eocd + 16);
  const out: ZipEntryInfo[] = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(pos) !== 0x02014b50) throw new Error('corrupt central directory');
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    out.push({
      method: zip.readUInt16LE(pos + 10),
      crc: zip.readUInt32LE(pos + 16),
      compressedSize: zip.readUInt32LE(pos + 20),
      size: zip.readUInt32LE(pos + 24),
      name: zip.toString('utf8', pos + 46, pos + 46 + nameLen),
    });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function collect(dir: string): ZipInput[] {
  const out: ZipInput[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        out.push({ name: relative(dir, full).split(sep).join('/'), data: readFileSync(full), mtime: statSync(full).mtime });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const TARGETS: readonly { dir: string; zip: string }[] = [
  { dir: 'dist', zip: 'paint-train-web.zip' },
  { dir: 'dist-crazygames', zip: 'paint-train-crazygames.zip' },
  { dir: 'dist-itch', zip: 'paint-train-itch.zip' },
];

function main(): number {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const releaseDir = join(root, 'release');
  mkdirSync(releaseDir, { recursive: true });
  for (const target of TARGETS) {
    const dir = join(root, target.dir);
    if (!existsSync(join(dir, 'index.html'))) {
      console.error(`package: ${target.dir}/index.html not found, run npm run build:all first`);
      return 1;
    }
    const entries = collect(dir);
    const zip = createZip(entries);
    const zipPath = join(releaseDir, target.zip);
    writeFileSync(zipPath, zip);

    const listed = listZip(readFileSync(zipPath));
    const byName = new Map(entries.map((e) => [e.name, e]));
    const ok =
      listed.length === entries.length &&
      listed.some((e) => e.name === 'index.html') &&
      listed.every((e) => {
        const src = byName.get(e.name);
        return src !== undefined && e.size === src.data.length && e.crc === crc32(src.data);
      });
    if (!ok) {
      console.error(`package: verification of ${target.zip} failed`);
      return 1;
    }
    console.info(`package: release/${target.zip}: ${listed.length} files, ${(zip.length / 1024).toFixed(1)} KB`);
    for (const e of listed) console.info(`  ${e.name} (${e.size} B)`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
