/**
 * Fabrique l'archive à remettre à Flok, après contrôle.
 *   node tools/package.js <dossier-du-jeu> [dossier-de-sortie]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from './zip.js';
import { validateGame, walk } from './validate.js';

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6); // noms en UTF-8
    header.writeUInt16LE(8, 8); // compressé
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    header.copy(record, 6, 4, 30);
    record.writeUInt32LE(offset, 42);
    local.push(header, nameBytes, packed);
    central.push(record, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

export async function packageGame(gameDir, outDir = 'dist') {
  const root = resolve(gameDir);
  const errors = await validateGame(root);
  if (errors.length) throw new Error(errors.join('\n'));
  const manifest = JSON.parse(await readFile(join(root, 'flok.game.json'), 'utf8'));
  const target = join(resolve(outDir), `${manifest.gameId}-${manifest.version}.zip`);
  const entries = [];
  for (const file of await walk(root)) {
    const name = relative(root, file.path).split(sep).join('/');
    // Le SDK est fourni par Flok ; les fichiers cachés et les archives précédentes restent chez vous.
    if (name === 'flok-games.js' || basename(name).startsWith('.') || file.path === target) continue;
    entries.push([name, await readFile(file.path)]);
  }
  await mkdir(resolve(outDir), { recursive: true });
  await writeFile(target, zip(entries.sort(([a], [b]) => a.localeCompare(b))));
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(`✓ ${await packageGame(process.argv[2] ?? '.', process.argv[3])}`);
  } catch (error) {
    console.error(error.message.split('\n').map((line) => `✗ ${line}`).join('\n'));
    process.exitCode = 1;
  }
}
