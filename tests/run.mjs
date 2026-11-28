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

// every tool's examples parse as that tool, cleanly, and round-trip
let exampleCount = 0;
for (const t of [...store.classic, ...store.modern]) {
  for (const ex of t.examples || []) {
    exampleCount++;
    const p = parseCommand(ex.cmd);
    if (p.error) {
      check(false, `${t.id} example "${ex.title}": ${p.error}`);
      continue;
    }
    check(p.tool === t, `${t.id} example "${ex.title}": parsed as ${p.tool.id}`);
    check(!p.unknown.length, `${t.id} example "${ex.title}": unknown ${p.unknown.join(' ')}`);
    check(!p.leftover.length, `${t.id} example "${ex.title}": leftover ${p.leftover.join(' ')}`);
    const out = renderText(buildTokens(p.tool, p.state), 'bash');
    const out2 = renderText(buildTokens(p.tool, parseCommand(out).state), 'bash');
    check(out === out2, `${t.id} example "${ex.title}": round trip\n   ${out}\n   ${out2}`);
  }
}
const noExamples = [...store.classic, ...store.modern].filter((t) => !(t.examples || []).length).map((t) => t.id);
console.log(`${exampleCount} tool examples; tools without any: ${noExamples.length}`);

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

// flags that start with a digit
for (const c of ['gdal_polygonize.py -8 landcover.tif out.gpkg', 'gdal_contour -3d -i 10 dem.tif c.gpkg', 'gdal_sieve.py -st 10 -4 a.tif b.tif']) {
  const p = parseCommand(c);
  check(!p.unknown.length && !p.leftover.length, `digit flag: ${c} → unknown ${p.unknown} leftover ${p.leftover}`);
}
// negative coordinates are still values
{
  const p = parseCommand('gdallocationinfo -wgs84 dem.tif -75.69 45.42');
  check(!p.unknown.length, 'negative positional');
}

// modern positionals with negative values keep the --name= form GDAL needs
{
  const p = parseCommand('gdal raster pixel-info --position-crs EPSG:4326 dem.tif --position=-80.97,43.38');
  const out = renderText(buildTokens(p.tool, p.state), 'bash');
  check(out.includes('--position=-80.97,43.38'), `negative modern positional: ${out}`);
}

// quoting: wildcards stay live only in file names
{
  const p = parseCommand(`gdaltindex -recursive -filename_filter "*.tif" index.gpkg tiles/`);
  const out = renderText(buildTokens(p.tool, p.state), 'bash');
  check(out.includes(`-filename_filter '*.tif'`), `glob in option value must be quoted: ${out}`);
  const v = parseCommand('gdalbuildvrt mosaic.vrt tiles/*.tif');
  check(renderText(buildTokens(v.tool, v.state), 'bash').endsWith('tiles/*.tif'), 'glob in file name stays unquoted');
}

// quoting
check(quote("it's", 'bash') === `"it's"`, 'bash quote');
check(quote('a b', 'powershell') === `'a b'`, 'ps quote');
check(quote("zoning = 'R1'", 'bash') === `"zoning = 'R1'"`, 'bash prefers double quotes around single quotes');
check(quote("it's $HOME", 'bash') === `'it'\\''s $HOME'`, 'bash keeps single quotes when $ present');
check(JSON.stringify(tokenize(`a "b c" 'd e' f\\ g`)) === JSON.stringify(['a', 'b c', 'd e', 'f g']), 'tokenize');
check(JSON.stringify(tokenize('gdalwarp \\\n  -r near a b')) === JSON.stringify(['gdalwarp', '-r', 'near', 'a', 'b']), 'continuation');

console.log(`${store.classic.length} classic, ${store.modern.length} modern, ${store.recipes.length} recipes — ${fail ? `${fail} failures` : 'all checks passed'}`);
process.exit(fail ? 1 : 0);
