#!/usr/bin/env node
// Writes a real, crawlable HTML page for every tool, how-to guide and index, plus sitemap.xml.
//
//   node scripts/build_pages.mjs                 # builds site/ for https://capitalcoders.ca/gdal/
//   SITE_URL=https://example.org/ node scripts/build_pages.mjs
//
// Each page has its full content in the HTML (titles, explanations, options, examples) so search engines
// and people without JavaScript see it; the app then takes over and adds the interactive form.
// Run after changing anything in data/.

import { readFile, writeFile, mkdir, rm, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'site'); // the deployable folder: upload its contents
const SITE = (process.env.SITE_URL || 'https://capitalcoders.ca/gdal/').replace(/\/?$/, '/');
const SITE_PATH = new URL(SITE).pathname;
const TODAY = new Date().toISOString().slice(0, 10);

globalThis.fetch = async (url) => {
  try {
    const text = await readFile(fileURLToPath(url), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { loadAll, store, CATEGORY_LABELS, MODERN_GROUP_LABELS } = await import('../assets/js/data.js');
const V = await import('../assets/js/views.js');
const { parseCommand, renderText, buildTokens } = await import('../assets/js/command.js');
await loadAll();

const esc = V.esc;
const clip = (s, n) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,;:.]+\S*$/, '')}…`;
};

/* ---------- page shell ---------- */

function page({ rel, title, description, main, rail = 'classic', current = null, bodyAttrs = {}, jsonld = [], noindex = false, absoluteBase = false }) {
  const depth = rel ? rel.split('/').length : 0;
  const base = absoluteBase ? SITE_PATH : depth ? '../'.repeat(depth) : './';
  const canonical = SITE + (rel ? `${rel}/` : '');
  const attrs = Object.entries({ 'data-view': 'article', ...bodyAttrs })
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
  const ld = jsonld.length ? `<script type="application/ld+json">${JSON.stringify(jsonld.length === 1 ? jsonld[0] : { '@context': 'https://schema.org', '@graph': jsonld.map(({ '@context': _, ...x }) => x) }).replace(/</g, '\\u003c')}</script>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <base href="${base}">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  ${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(canonical)}">`}
  <meta name="theme-color" content="#edf1ee" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#121c21" media="(prefers-color-scheme: dark)">
  <meta property="og:site_name" content="GDAL Command Studio">
  <meta property="og:type" content="${rel ? 'article' : 'website'}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${esc(SITE)}assets/og.png">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="assets/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:ital,wght@0,400;0,500;0,600;1,400&family=Martian+Mono:wdth,wght@75..112.5,300..600&display=swap">
  <link rel="stylesheet" href="assets/style.css">
  <link rel="modulepreload" href="assets/js/app.js">
  <script>
    (function () {
      var t = localStorage.getItem('gcs-theme');
      if (t) document.documentElement.dataset.theme = t;
    })();
  </script>
  <script type="module" src="assets/js/app.js"></script>
  ${ld}
</head>
<body${attrs}>
  <a class="skip" href="${esc(SITE_PATH + (rel ? rel + '/' : ''))}#main">Skip to the content</a>
  <header class="topbar">
    <button class="icon-btn rail-toggle" type="button" aria-controls="rail" aria-expanded="false" title="Show tools">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      <span class="sr-only">Tools</span>
    </button>
    <a class="wordmark" href="./">
      <svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M4 22c4-6 8-2 12-8s9-4 12-8" />
        <path d="M4 27c5-5 9-1 13-6s8-3 11-6" />
        <path d="M4 17c3-5 7-3 10-8s7-4 10-5" />
      </svg>
      <span>GDAL <b>Command Studio</b></span>
    </a>
    <nav class="top-actions" aria-label="Site">
      <a class="text-btn" href="how-to/">Guides</a>
      <a class="text-btn" href="tools/">All tools</a>
      <button class="text-btn" type="button" data-action="paste">Paste a command</button>
      <a class="text-btn" href="${V.REPO}" rel="noopener">GitHub</a>
      <button class="icon-btn" type="button" data-action="theme" title="Switch light / dark">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></svg>
        <span class="sr-only">Switch theme</span>
      </button>
    </nav>
  </header>

  <div class="shell">
    <aside class="rail" id="rail" aria-label="Tools">
      <nav class="rail-nav" aria-label="Site">
        <a href="./">Home</a>
        <a href="how-to/">How-to guides</a>
        <a href="tools/">All tools</a>
        <button type="button" data-action="paste">Paste a command</button>
        <a href="${V.REPO}" rel="noopener">GitHub</a>
      </nav>
      <div class="catalog-switch" role="tablist" aria-label="Which commands">
        <button role="tab" type="button" data-catalog="classic" aria-selected="${rail === 'classic'}">Classic tools</button>
        <button role="tab" type="button" data-catalog="modern" aria-selected="${rail === 'modern'}">New <code>gdal</code> CLI</button>
      </div>
      <label class="rail-search">
        <span class="sr-only">Find a tool</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>
        <input type="search" placeholder="Find a tool" autocomplete="off" spellcheck="false" enterkeyhint="go">
        <kbd>/</kbd>
      </label>
      <nav class="rail-list" aria-label="Tool list">${V.railHTML({ catalog: rail, current })}</nav>
      <p class="rail-foot">${store.classic.length} classic tools and ${store.modern.length} <code>gdal</code> commands, from GDAL ${esc(store.gdalVersion)}.</p>
    </aside>
    <div class="rail-backdrop" hidden></div>

    <main id="main" class="main" tabindex="-1">
${main}
    </main>

    <aside class="dock" aria-label="Your command"></aside>
  </div>

  <dialog class="paste-dialog" aria-labelledby="paste-title">
    <form method="dialog" class="paste-form">
      <h2 id="paste-title">Read a command</h2>
      <p>Paste any GDAL or OGR command. It opens in the form with each part explained.</p>
      <textarea name="cmd" rows="6" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="gdalwarp -t_srs EPSG:3857 -r bilinear input.tif output.tif"></textarea>
      <p class="paste-error" role="alert" hidden></p>
      <div class="paste-actions">
        <button class="text-btn" value="cancel" type="submit" formnovalidate>Cancel</button>
        <button class="solid-btn" value="open" type="submit">Open in the form</button>
      </div>
    </form>
  </dialog>

  <div class="toast" role="status" aria-live="polite"></div>
</body>
</html>
`;
}

/* ---------- structured data ---------- */

const website = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE}#website`,
  name: 'GDAL Command Studio',
  url: SITE,
  description: 'A free visual builder for GDAL and OGR commands, with every option explained in plain English.',
};
const webapp = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'GDAL Command Studio',
  url: SITE,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'Any (runs in the browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  isAccessibleForFree: true,
  license: 'https://opensource.org/licenses/MIT',
  codeRepository: V.REPO,
};
const crumbs = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, rel], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + (rel ? `${rel}/` : '') })),
});

/* ---------- write pages ---------- */

// A page's date only moves when its content changes (kept in scripts/page-dates.json),
// so the sitemap's lastmod is honest and unchanged pages aren't re-uploaded.
const DATES_FILE = path.join(ROOT, 'scripts', 'page-dates.json');
let dates = {};
try {
  dates = JSON.parse(await readFile(DATES_FILE, 'utf8'));
} catch {}
const newDates = {};
const written = [];
async function write(rel, html, { sitemap = true, priority = '0.6' } = {}) {
  const hash = createHash('sha1').update(html).digest('hex').slice(0, 16);
  const date = dates[rel]?.hash === hash ? dates[rel].date : TODAY;
  newDates[rel] = { hash, date };
  await put(path.join(OUT, rel, 'index.html'), html.replaceAll('__DATE__', date));
  if (sitemap) written.push({ rel, priority, date });
}

// Only files whose content changed are rewritten, and files no longer produced are removed,
// so PhpStorm (or rsync) uploads just what changed.
const produced = new Set();
async function put(file, content) {
  produced.add(file);
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
  try {
    if (buf.equals(await readFile(file))) return;
  } catch {}
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, buf);
}
async function copyTree(src, dst) {
  if ((await stat(src)).isDirectory()) {
    for (const e of await readdir(src)) await copyTree(path.join(src, e), path.join(dst, e));
  } else await put(dst, await readFile(src));
}
await mkdir(OUT, { recursive: true });
for (const f of ['assets', 'data', 'manifest.webmanifest']) await copyTree(path.join(ROOT, f), path.join(OUT, f));
// the site's own Apache rules (the repo-root .htaccess is only a deploy shim)
await put(path.join(OUT, '.htaccess'), await readFile(path.join(ROOT, 'site.htaccess')));

// Home
await write(
  '',
  page({
    rel: '',
    title: 'GDAL Command Studio: build GDAL commands, every option explained',
    description: `Free visual GDAL command builder: gdalwarp, gdal_translate, ogr2ogr and ${store.classic.length + store.modern.length - 3} more tools, every flag explained, with tested examples.`,
    main: V.homeHTML(),
    bodyAttrs: { 'data-view': 'home' },
    jsonld: [website, webapp],
  }),
  { priority: '1.0' },
);

// Tool pages
for (const tool of [...store.classic, ...store.modern]) {
  const rel = V.toolSlug(tool);
  const prog = V.progName(tool);
  const nEx = (tool.examples || []).length;
  const nOpt = tool.groups.reduce((n, g) => n + g.fields.length, 0);
  // keyword first, under ~65 characters so search results show it whole
  const title = [`${prog} examples: ${tool.title}`, `${prog}: ${tool.title}`, `${prog} examples & options`, prog].find((t) => t.length <= 65) || prog;
  const tail = ` ${nEx} tested examples, ${nOpt} options explained.`;
  const description = clip(tool.summary, 158 - tail.length).replace(/[.…]?$/, '.') + tail;
  const article = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: `${prog}: ${tool.title}`,
    description: tool.summary,
    url: `${SITE}${rel}/`,
    dateModified: '__DATE__',
    inLanguage: 'en',
    isPartOf: { '@id': `${SITE}#website` },
    about: { '@type': 'SoftwareApplication', name: 'GDAL', url: 'https://gdal.org', applicationCategory: 'GIS software' },
    proficiencyLevel: 'Beginner',
  };
  const hub = tool.catalog === 'modern' ? ['New gdal CLI', 'tools'] : [CATEGORY_LABELS[tool.category] || 'Tools', 'tools'];
  await write(
    rel,
    page({
      rel,
      title,
      description,
      main: V.toolStaticHTML(tool),
      rail: tool.catalog,
      current: tool,
      bodyAttrs: { 'data-view': 'tool' },
      jsonld: [article, crumbs([['GDAL Command Studio', ''], hub, [prog, rel]])],
    }),
    { priority: tool.catalog === 'classic' ? '0.9' : '0.7' },
  );
}

// How-to guides
for (const r of store.recipes) {
  const p = parseCommand(r.cmd);
  if (p.error) throw new Error(`Recipe "${r.title}": ${p.error}`);
  const rel = `how-to/${V.recipeSlug(r)}`;
  const lower = `${r.title.charAt(0).toLowerCase()}${r.title.slice(1)}`.replace(/\s*\(new CLI\)$/, '');
  const title = [`How to ${lower} with GDAL`, `How to ${lower}`, r.title].find((t) => t.length <= 65) || r.title;
  const cmd = renderText(buildTokens(p.tool, p.state), 'bash', false);
  const description = clip(`${r.why || ''} The ${V.progName(p.tool)} command: ${cmd}`, 158);
  const howto = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: title,
    description: r.why || title,
    tool: [{ '@type': 'HowToTool', name: 'GDAL' }],
    step: [
      { '@type': 'HowToStep', name: 'Install GDAL', text: 'Install GDAL with brew install gdal, apt install gdal-bin, conda install -c conda-forge gdal, or OSGeo4W on Windows.' },
      { '@type': 'HowToStep', name: 'Run the command', text: cmd },
    ],
  };
  await write(
    rel,
    page({
      rel,
      title,
      description,
      main: V.howtoHTML(r),
      rail: p.tool.catalog,
      bodyAttrs: { 'data-cmd': r.cmd },
      jsonld: [howto, crumbs([['GDAL Command Studio', ''], ['How-to guides', 'how-to'], [r.title, rel]])],
    }),
    { priority: '0.8' },
  );
}

await write(
  'how-to',
  page({
    rel: 'how-to',
    title: 'GDAL how-to guides: copy-ready commands for common GIS jobs',
    description: `${store.recipes.length} step-by-step GDAL and OGR commands: reproject, clip, convert, compress, mosaic, hillshade, contours and more, each explained part by part.`,
    main: V.howtoIndexHTML(),
    jsonld: [crumbs([['GDAL Command Studio', ''], ['How-to guides', 'how-to']])],
  }),
  { priority: '0.8' },
);

await write(
  'tools',
  page({
    rel: 'tools',
    title: 'Every GDAL tool and command, explained',
    description: `All ${store.classic.length} classic GDAL/OGR utilities and ${store.modern.length} gdal CLI commands with plain-English option reference and tested examples.`,
    main: V.toolsIndexHTML(),
    jsonld: [crumbs([['GDAL Command Studio', ''], ['All tools', 'tools']])],
  }),
  { priority: '0.8' },
);

// 404 (absolute base so it works at any depth)
await put(
  path.join(OUT, '404.html'),
  page({
    rel: '',
    title: 'Page not found | GDAL Command Studio',
    description: 'This page does not exist.',
    main: `<article class="howto"><h1>That page isn't here</h1><p class="tool-summary">The link may be old or mistyped. Try <a href="tools/">every GDAL tool</a>, the <a href="how-to/">how-to guides</a>, or search the tool list.</p></article>${V.footerHTML()}`,
    noindex: true,
    absoluteBase: true,
  }),
);

// sitemap + robots
const urls = written
  .map(({ rel, priority, date }) => `  <url><loc>${esc(SITE + (rel ? `${rel}/` : ''))}</loc><lastmod>${date}</lastmod><priority>${priority}</priority></url>`)
  .join('\n');
await put(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
await put(
  path.join(OUT, 'robots.txt'),
  `# Only used when this folder is the root of a site. On capitalcoders.ca add the Sitemap line to the root robots.txt.\nUser-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`,
);

await writeFile(DATES_FILE, `${JSON.stringify(newDates, null, 1)}\n`);

// remove anything left from earlier builds
async function prune(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      await prune(p);
      if (!(await readdir(p)).length) await rm(p, { recursive: true });
    } else if (!produced.has(p)) await rm(p);
  }
}
await prune(OUT);

console.log(`Wrote site/ with ${written.length} pages + 404.html and sitemap.xml for ${SITE}`);
