/**
 * Charge rules.js comme le serveur Flok : dans un contexte vierge. Ni console,
 * ni minuteur, ni rien de Node — ce qui passe ici passe en production.
 */
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const NAMES = ['setup', 'turn', 'apply', 'outcome', 'view', 'timeout', 'leave'];

export async function loadRules(path) {
  const source = await readFile(path, 'utf8');
  const body = source.replace(/(^|[;}])(\s*)export\s+(?=(?:async\s+)?(?:function|const|let)\b)/gm, '$1$2');
  const exported = NAMES.map((n) => `${n}: typeof ${n} === 'function' ? ${n} : undefined`).join(', ');
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  return new vm.Script(`'use strict';\n${body}\n;({ ${exported} })`, { filename: path }).runInContext(context, { timeout: 200 });
}
