#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const REG = JSON.parse(fs.readFileSync(path.join(DIR, '..', '..', 'bot', 'i18n', 'registry.json'), 'utf8'));

export function render(reg) {
  const locales = {};
  for (const l of reg.locales) locales[l.code] = { status: l.status, script: l.script || 'Latn', dir: l.dir || 'ltr' };
  return 'export const LEARNING_LANGS = ' + JSON.stringify([reg.target]) + ';\n'
    + 'export const TARGET_LOCALES = ' + JSON.stringify(Object.keys(reg.targetLocales)) + ';\n'
    + 'export const LOCALES = ' + JSON.stringify(locales) + ';\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(DIR, 'src', 'locales.js');
  fs.writeFileSync(out, render(REG));
  console.log('wrote', out, Object.keys(REG.locales).length);
}
