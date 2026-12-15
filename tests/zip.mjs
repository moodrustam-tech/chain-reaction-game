// Archive for game portals (npm run zip): runs on any OS and holds exactly dist/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

// Reads a zip through its central directory: { 'path/name': Buffer }.
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataAt = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const body = buf.subarray(dataAt, dataAt + size);
    out[name] = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export async function run(check) {
  console.log('Архив для игровых площадок (npm run zip)');
  const script = JSON.parse(readFileSync('package.json', 'utf8')).scripts.zip ?? '';
  check(/node tools\/zip\.mjs/.test(script) && !/(^|&&|;)\s*(rm|cd|zip)\b/.test(script),
    'npm run zip собирает архив через Node, без rm, cd и zip (работает в Windows)');

  const dir = mkdtempSync(join(tmpdir(), 'cr-zip-'));
  try {
    const src = join(dir, 'dist');
    mkdirSync(join(src, 'assets', 'deep'), { recursive: true });
    const files = {
      'index.html': Buffer.from('<!DOCTYPE html><title>Цепная реакция</title>'),
      'assets/app.js': Buffer.from('console.log(1);'.repeat(500)),
      'assets/deep/noise.bin': Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 251)),
      'assets/empty.txt': Buffer.alloc(0),
    };
    for (const [name, data] of Object.entries(files)) writeFileSync(join(src, name), data);
    const out = join(dir, 'game.zip');
    execFileSync(process.execPath, ['tools/zip.mjs', src, out], { stdio: 'pipe' });
    const got = readZip(readFileSync(out));
    check(Object.keys(got).sort().join() === Object.keys(files).sort().join(),
      'в архиве ровно файлы сборки, index.html в корне, пути через «/»');
    check(Object.entries(files).every(([n, d]) => got[n]?.equals(d)),
      'содержимое файлов в архиве совпадает побайтно (сжатые и несжатые)');

    let refused = false;
    try {
      execFileSync(process.execPath, ['tools/zip.mjs', join(dir, 'missing'), join(dir, 'x.zip')], { stdio: 'pipe' });
    } catch (e) { refused = /npm run build/.test(String(e.stderr)); }
    check(refused, 'без сборки архив не создаётся и выводится понятная ошибка');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
