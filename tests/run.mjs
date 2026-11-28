// Node test harness: loads the real catalogs and checks every recipe parses cleanly and round-trips.
//   node tests/run.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

globalThis.fetch = async (url) => {
  const path = fileURLToPath(url);
  try {
    const text = await readFile(path, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { loadAll, store, findTool } = await import('../assets/js/data.js');
const { parseCommand, buildTokens, renderText, quote, tokenize } = await import('../assets/js/command.js');
await loadAll();

let fail = 0;
const check = (cond, msg) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg);
  }
};

// recipes parse with no unknown flags or leftover words, and round-trip
for (const r of store.recipes) {
  const p = parseCommand(r.cmd);
  if (p.error) {
    check(false, `${r.title}: ${p.error}`);
    continue;
  }
  check(!p.unknown.length, `${r.title}: unknown ${p.unknown.join(' ')}`);
  check(!p.leftover.length, `${r.title}: leftover ${p.leftover.join(' ')}`);
  const out = renderText(buildTokens(p.tool, p.state), 'bash');
  const again = parseCommand(out);
  const out2 = renderText(buildTokens(again.tool, again.state), 'bash');
  check(out === out2, `${r.title}: round trip\n   ${out}\n   ${out2}`);
  if (process.argv.includes('-v')) console.log(out);
}

// counterpart links resolve
for (const t of store.classic) if (t.counterpart) check(findTool('modern', t.counterpart), `${t.id}: modern counterpart "${t.counterpart}" not found`);
// modern -> classic links only show when that classic tool is catalogued, so just list the gaps
const gaps = [...new Set(store.modern.filter((t) => t.counterpart && !findTool('classic', t.counterpart) && !findTool('classic', `${t.counterpart}.py`)).map((t) => t.counterpart))];
if (gaps.length) console.log(`classic tools not catalogued yet: ${gaps.join(', ')}`);

// field sanity
for (const t of [...store.classic, ...store.modern]) {
  for (const f of t.fieldsByKey.values()) {
    for (const a of f.args) if (a.type === 'enum') check(Array.isArray(a.choices) && a.choices.length, `${t.id} ${f.key}: enum without choices`);
  }
}

// quoting
check(quote("it's", 'bash') === `'it'\\''s'`, 'bash quote');
check(quote('a b', 'powershell') === `'a b'`, 'ps quote');
check(JSON.stringify(tokenize(`a "b c" 'd e' f\\ g`)) === JSON.stringify(['a', 'b c', 'd e', 'f g']), 'tokenize');
check(JSON.stringify(tokenize('gdalwarp \\\n  -r near a b')) === JSON.stringify(['gdalwarp', '-r', 'near', 'a', 'b']), 'continuation');

console.log(`${store.classic.length} classic, ${store.modern.length} modern, ${store.recipes.length} recipes — ${fail ? `${fail} failures` : 'all checks passed'}`);
process.exit(fail ? 1 : 0);
