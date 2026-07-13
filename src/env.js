import { readFileSync } from 'node:fs';

/** Tiny .env loader (no deps): file values fill gaps, process.env wins. */
export function loadEnv(path = new URL('../.env', import.meta.url)) {
  const out = { ...process.env };
  try {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* .env optional */
  }
  return out;
}
