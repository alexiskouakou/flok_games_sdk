/**
 * Contrôle d'un paquet de jeu avant remise à Flok.
 *   node tools/validate.js <dossier-du-jeu>
 */
import { readFile, readdir, stat, lstat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMatch, LIMITS } from '../runtime/match.js';
import { loadRules } from '../runtime/load.js';

const SHARED = /\/games\/_shared\/1\.0\/([A-Za-z0-9_./-]+)/g;
const packFiles = new Set(['theme.css', 'manifest.json']);
const manifestUrl = new URL('../assets/v1.0/manifest.json', import.meta.url);
for (const a of JSON.parse(await readFile(manifestUrl, 'utf8')).assets) packFiles.add(a.file.replace(/^assets\//, '').replace(/\.png$/, '.webp'));

/** Genres reconnus par Flok (la liste retenue en administration fait foi à la publication). */
const CATEGORIES = ['plateau', 'cartes', 'mots', 'reflexion', 'ambiance', 'rencontre'];

const MAX_PACKAGE = 20 * 1024 * 1024;
const MAX_FILES = 500;
/** Types acceptés par la console Flok. */
export const EXTENSIONS = ['html', 'js', 'css', 'json', 'png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'mp3', 'ogg', 'wav', 'woff', 'woff2', 'ttf', 'txt', 'md'];
const FORBIDDEN_IN_RULES = [
  [/\bMath\s*\.\s*random\b/, 'Math.random (utiliser rng)'],
  [/\bDate\b/, 'Date (le temps appartient au serveur)'],
  [/\bimport\b/, 'import (les règles tiennent dans un seul fichier)'],
  [/\bexport\s+(?!function\b|const\b|let\b)/, 'cette forme d’export (seulement export function, const ou let)'],
  [/\b(require|fetch|eval|Function|process|globalThis|XMLHttpRequest|WebSocket|setTimeout|setInterval)\b/, 'accès système ou réseau'],
];
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');

export async function walk(dir) {
  const found = [];
  for (const name of await readdir(dir)) {
    if (name === '.DS_Store' || name === '__MACOSX') continue;
    const path = join(dir, name);
    const info = await lstat(path);
    if (info.isDirectory()) found.push(...await walk(path));
    else found.push({ path, size: info.size, link: info.isSymbolicLink() });
  }
  return found;
}

export async function validateGame(gameDir) {
  const root = resolve(gameDir);
  const errors = [];
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(root, 'flok.game.json'), 'utf8'));
  } catch {
    return ['flok.game.json absent ou illisible'];
  }

  if (manifest.schemaVersion !== 2) errors.push('schemaVersion doit valoir 2');
  if (manifest.protocolVersion !== 1) errors.push('protocolVersion doit valoir 1');
  if (!/^[a-z0-9-]{3,40}$/.test(manifest.gameId ?? '')) errors.push('gameId : 3 à 40 caractères a-z, 0-9, -');
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version ?? '')) errors.push('version : format 1.0.0');
  if (!manifest.title || manifest.title.length > 40) errors.push('title : 1 à 40 caractères');
  if (!['portrait', 'landscape'].includes(manifest.orientation)) errors.push('orientation : portrait ou landscape');
  const { minPlayers: min, maxPlayers: max, turnSeconds } = manifest;
  if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 2 && max <= 4 && min <= max)) errors.push('minPlayers et maxPlayers : entiers, 2 à 4');
  if (!(Number.isInteger(turnSeconds) && turnSeconds >= 5 && turnSeconds <= 300)) errors.push('turnSeconds : 5 à 300');
  const { category, durationMinutes: duration } = manifest;
  if (category !== undefined && !CATEGORIES.includes(category)) errors.push(`category : ${CATEGORIES.join(', ')}`);
  if (duration !== undefined && !(Array.isArray(duration) && duration.length === 2 && duration.every(Number.isInteger)
    && duration[0] >= 1 && duration[1] <= 240 && duration[0] <= duration[1])) errors.push('durationMinutes : [minimum, maximum], 1 à 240');
  for (const key of ['entry', 'rules']) {
    const value = manifest[key];
    const ok = typeof value === 'string' && resolve(root, value).startsWith(root)
      && await stat(resolve(root, value)).then((s) => s.isFile(), () => false);
    if (!ok) errors.push(`${key} : fichier introuvable`);
  }

  const files = await walk(root);
  if (files.some((f) => f.link)) errors.push('les liens symboliques sont refusés');
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_PACKAGE) errors.push('paquet de plus de 20 Mio');
  if (files.length > MAX_FILES) errors.push('plus de 500 fichiers');
  for (const f of files) {
    if (!EXTENSIONS.includes(extname(f.path).slice(1).toLowerCase())) errors.push(`${relative(root, f.path)} : type de fichier interdit`);
  }
  for (const f of files) {
    if (relative(root, f.path) === 'flok-games.js') continue; // remplacé par Flok
    if (!['.html', '.js', '.css'].includes(extname(f.path)) || f.link) continue;
    const code = stripComments(await readFile(f.path, 'utf8'));
    // Les adresses d'espaces de noms (SVG) ne déclenchent aucun accès.
    for (const [, ref] of code.matchAll(SHARED)) {
      if (!packFiles.has(ref)) errors.push(`${relative(root, f.path)} : ${ref} n’existe pas dans le pack commun`);
    }
    if (/\b(https?|wss?):\/\/(?!www\.w3\.org)/.test(code)) errors.push(`${relative(root, f.path)} : adresse externe interdite`);
  }
  if (errors.length) return errors;

  const source = stripComments(await readFile(join(root, manifest.rules), 'utf8'));
  for (const [pattern, label] of FORBIDDEN_IN_RULES) {
    if (pattern.test(source)) errors.push(`règles : ${label} interdit`);
  }
  if (Buffer.byteLength(source) > 64 * 1024) errors.push('règles : plus de 64 Kio');
  if (errors.length) return errors; // on n'exécute pas un fichier refusé

  try {
    const rules = await loadRules(join(root, manifest.rules));
    for (const name of ['setup', 'turn', 'apply', 'outcome']) {
      if (typeof rules[name] !== 'function') errors.push(`règles : fonction ${name} manquante`);
    }
    if (errors.length) return errors;
    for (let count = min; count <= max; count++) {
      const players = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
      const match = createMatch({ id: 'controle', manifest, rules, players, seed: 'controle', now: 0 });
      for (let seat = 0; seat < count; seat++) {
        const snapshot = match.snapshot(seat, 0);
        if (Buffer.byteLength(JSON.stringify(snapshot.view) ?? '') > LIMITS.stateBytes) errors.push('règles : état de plus de 32 Kio');
        if (!snapshot.outcome && !snapshot.turn.every((s) => Number.isInteger(s) && s >= 0 && s < count)) errors.push('règles : turn() renvoie un siège inconnu');
        if (!snapshot.outcome && snapshot.turn.length === 0) errors.push('règles : personne ne peut jouer au départ');
      }
    }
  } catch (error) {
    errors.push(`règles : ${error.message}`);
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = await validateGame(process.argv[2] ?? '.');
  console.log(errors.length ? errors.map((e) => `✗ ${e}`).join('\n') : '✓ paquet conforme');
  process.exitCode = errors.length ? 1 : 0;
}
