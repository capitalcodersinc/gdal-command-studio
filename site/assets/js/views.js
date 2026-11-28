// HTML-string views shared by the browser app and the static page builder (scripts/build_pages.mjs).
// No DOM access here: everything returns strings, so Node can render the same markup crawlers index.

import { store, findTool, CATEGORY_LABELS, CATEGORY_ORDER, MODERN_GROUP_LABELS } from './data.js';
import { parseCommand, buildTokens, quoteToken, renderText, explain } from './command.js';

export const REPO = 'https://github.com/capitalcodersinc/gdal-command-studio';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ---------- URLs (all relative to the site root, which every page sets with <base>) ---------- */

export function toolSlug(tool) {
  return tool.catalog === 'modern' ? tool.program.join('-') : tool.id;
}
export function toolHref(tool, cmd) {
  return `${toolSlug(tool)}/${cmd ? `?cmd=${encodeURIComponent(cmd)}` : ''}`;
}
export function toolBySlug(slug) {
  return store.classic.find((t) => t.id === slug) || store.modern.find((t) => toolSlug(t) === slug) || null;
}
export function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
export function recipeSlug(r) {
  return r.slug || slugify(r.title);
}
export function recipeHref(r) {
  return `how-to/${recipeSlug(r)}/`;
}
export function progName(tool) {
  return tool.catalog === 'modern' ? tool.program.join(' ') : tool.id;
}
export function counterpartOf(tool) {
  if (!tool.counterpart) return null;
  return tool.catalog === 'classic' ? findTool('modern', tool.counterpart) : findTool('classic', tool.counterpart) || findTool('classic', `${tool.counterpart}.py`);
}
export function recipesForTool(tool) {
  return store.recipes.filter((r) => parseCommand(r.cmd).tool === tool);
}

/* ---------- small pieces ---------- */

export function tokensHTML(tokens, shell = 'bash') {
  return tokens.map((t) => `<span class="tok tok-${t.role}">${esc(quoteToken(t, shell))}</span>`).join(' ');
}

export function commandHTML(cmd) {
  const p = parseCommand(cmd);
  if (p.error) return esc(cmd);
  return tokensHTML(buildTokens(p.tool, p.state));
}

/** Rail list markup. */
export function railHTML({ catalog = 'classic', query = '', current = null } = {}) {
  const q = query.trim().toLowerCase();
  const matches = (t) => !q || q.split(/\s+/).every((w) => t.search.includes(w));
  const groups = [];
  if (q) {
    const a = store.classic.filter(matches);
    const b = store.modern.filter(matches);
    if (a.length) groups.push(['Classic tools', a]);
    if (b.length) groups.push(['New gdal CLI', b]);
  } else if (catalog === 'classic') {
    for (const cat of [...CATEGORY_ORDER, ...new Set(store.classic.map((t) => t.category))]) {
      const items = store.classic.filter((t) => t.category === cat);
      const label = CATEGORY_LABELS[cat] || cat;
      if (items.length && !groups.some((g) => g[0] === label)) groups.push([label, items]);
    }
  } else {
    for (const [g, label] of Object.entries(MODERN_GROUP_LABELS)) {
      const items = store.modern.filter((t) => t.category === g);
      if (items.length) groups.push([label, items]);
    }
  }
  if (!groups.length) {
    return `<p class="rail-empty">No tool matches “${esc(query)}”. Try a task word like <em>reproject</em>, <em>clip</em> or <em>contour</em>.</p>`;
  }
  return groups
    .map(
      ([title, items]) => `<section><h2>${esc(title)}</h2><ul>${items
        .map((t) => {
          const name = t.catalog === 'modern' ? t.program.slice(1).join(' ') : t.id;
          const cur = current === t ? ' aria-current="page"' : '';
          return `<li><a href="${toolHref(t)}"${cur}><span class="rail-title">${esc(t.title)}</span><code>${esc(name)}</code></a></li>`;
        })
        .join('')}</ul></section>`,
    )
    .join('');
}

export function footerHTML() {
  return `<footer class="site-foot">
      <p>GDAL Command Studio is free and open source under the MIT licence. It isn't affiliated with the GDAL project or OSGeo. <a href="https://gdal.org" rel="noopener">GDAL</a> is the work of its many contributors.</p>
      <p><a href="tools/">All GDAL tools and commands</a> · <a href="how-to/">GDAL how-to guides</a> · <a href="${REPO}" rel="noopener">Source on GitHub</a> · <a href="${REPO}/blob/main/CONTRIBUTING.md" rel="noopener">Improve an explanation</a></p>
    </footer>`;
}

/* ---------- home ---------- */

export function recipeItemHTML(r) {
  const parsed = parseCommand(r.cmd);
  if (parsed.error) return '';
  const search = `${r.title} ${r.why || ''} ${r.cmd}`.toLowerCase();
  return `<li class="recipe" data-search="${esc(search)}"><a href="${recipeHref(r)}">
    <span class="recipe-title">${esc(r.title)}</span>
    ${r.why ? `<span class="recipe-why">${esc(r.why)}</span>` : ''}
    <code class="recipe-cmd">${tokensHTML(buildTokens(parsed.tool, parsed.state))}</code></a></li>`;
}

function recipeCatsHTML(recipes) {
  const cats = [...new Set(recipes.map((r) => r.category))];
  return cats
    .map(
      (c) => `<section class="recipe-cat"><h3>${esc(c)}</h3><ul>${recipes
        .filter((r) => r.category === c)
        .map(recipeItemHTML)
        .join('')}</ul></section>`,
    )
    .join('');
}

export function homeHTML() {
  const exampleCmd = 'gdalwarp -t_srs EPSG:3857 -r bilinear dem.tif dem_3857.tif';
  return `
    <section class="hero">
      <h1>Build GDAL commands you can read.</h1>
      <p class="lede">Pick a GDAL or OGR tool, fill in a form, and watch the command write itself, with every flag explained in plain English. Nothing is uploaded and nothing runs here: copy the command and run it on your own machine.</p>
      <figure class="anatomy" aria-label="An example command, labelled">
        <div class="anatomy-row">
          <span class="part" style="--d:0"><code class="tok tok-program">gdalwarp</code><span class="callout">the tool</span></span>
          <span class="part" style="--d:1"><code><span class="tok tok-flag">-t_srs</span> <span class="tok tok-value">EPSG:3857</span></code><span class="callout">reproject to web-map coordinates</span></span>
          <span class="part" style="--d:2"><code><span class="tok tok-flag">-r</span> <span class="tok tok-value">bilinear</span></code><span class="callout">smooth the pixels as they move</span></span>
          <span class="part" style="--d:3"><code class="tok tok-input">dem.tif</code><span class="callout">read this</span></span>
          <span class="part" style="--d:4"><code class="tok tok-output">dem_3857.tif</code><span class="callout">write this</span></span>
        </div>
      </figure>
      <div class="hero-actions">
        <a class="solid-btn" href="gdalwarp/?cmd=${encodeURIComponent(exampleCmd)}">Open this example</a>
        <button class="text-btn" type="button" data-action="paste-hero">Read a command you already have</button>
      </div>
    </section>

    <section class="recipes" aria-labelledby="recipes-h">
      <div class="section-head">
        <h2 id="recipes-h">Start from a common job</h2>
        <label class="filter"><span class="sr-only">Filter jobs</span><input type="search" placeholder="Filter jobs, e.g. clip or shapefile" autocomplete="off"></label>
      </div>
      <div class="recipe-cats">${recipeCatsHTML(store.recipes)}</div>
    </section>

    <section class="catalogs" aria-labelledby="cat-h">
      <h2 id="cat-h">Two ways to call GDAL</h2>
      <div class="catalog-cols">
        <div>
          <h3>Classic tools</h3>
          <p><code>gdal_translate</code>, <code>gdalwarp</code>, <code>ogr2ogr</code> and the rest. These are in every tutorial and every GDAL install. Each one here is documented option by option in plain English, with worked examples.</p>
          <p class="catalog-links">${store.classic
            .slice(0, 12)
            .map((t) => `<a href="${toolHref(t)}"><code>${esc(t.id)}</code></a>`)
            .join(' ')} <a href="tools/">and ${store.classic.length - 12} more</a></p>
        </div>
        <div>
          <h3>New <code>gdal</code> command line</h3>
          <p>GDAL 3.11 added one program with consistent subcommands, such as <code>gdal raster reproject</code> and <code>gdal vector clip</code>. This catalog is generated from GDAL ${esc(store.gdalVersion)} itself, so it lists every option exactly as GDAL defines it.</p>
          <p class="catalog-links">${['gdal raster reproject', 'gdal raster convert', 'gdal raster clip', 'gdal raster calc', 'gdal vector convert', 'gdal vector clip', 'gdal vector sql', 'gdal raster hillshade']
            .map((id) => findTool('modern', id))
            .filter(Boolean)
            .map((t) => `<a href="${toolHref(t)}"><code>${esc(progName(t))}</code></a>`)
            .join(' ')} <a href="tools/#modern">all ${store.modern.length} commands</a></p>
        </div>
      </div>
    </section>
    ${footerHTML()}`;
}

/* ---------- tool page: static, crawlable reference ---------- */

function usageLine(tool) {
  const pos = tool.positionals.map((p) => {
    const name = `<${p.label.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')}>`;
    const s = p.repeat ? `${name}…` : name;
    return p.required ? s : `[${s}]`;
  });
  const lead = tool.positionals.filter((p) => p.leading).length;
  return [progName(tool), ...pos.slice(0, lead), '[options]', ...pos.slice(lead)].join(' ');
}

function argsSyntax(f) {
  return f.args
    .map((a) => {
      const n = `<${a.label.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').replace(/\s+/g, '_')}>`;
      return a.optional ? `[${n}]` : n;
    })
    .join(f.pack || ' ');
}

function fieldRefHTML(f) {
  const flag = f.positional ? (f.leading ? 'mode' : f.kind === 'output' ? 'output' : f.kind === 'input' ? 'input' : 'value') : `${f.flag}${f.args.length ? ` ${argsSyntax(f)}` : ''}`;
  const choices = f.args.find((a) => a.choices?.length);
  const choiceList =
    choices && choices.choices.length <= 40
      ? `<ul class="ref-choices">${choices.choices
          .map((c) => `<li><code>${esc(c)}</code>${choices.choiceHelp?.[c] ? ` ${esc(choices.choiceHelp[c])}` : ''}</li>`)
          .join('')}</ul>`
      : '';
  const id = `opt-${String(f.key).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`;
  return `<div class="field${f.positional ? ` field-${f.kind}` : ''}" id="${esc(id)}">
      <div class="field-head"><h3 class="field-label">${esc(f.label)}</h3><code class="flag"${f.aliases.length ? ` title="Also written ${esc(f.aliases.join(', '))}"` : ''}>${esc(flag)}</code>${f.required ? '<span class="req">Required</span>' : ''}</div>
      ${f.help ? `<p class="field-help">${esc(f.help)}</p>` : ''}
      ${choiceList}
      ${f.tip ? `<p class="field-tip"><span class="tip-mark">Tip</span>${esc(f.tip)}</p>` : ''}
      ${f.aliases.length ? `<p class="field-gdal">Also written ${f.aliases.map((a) => `<code>${esc(a)}</code>`).join(', ')}.</p>` : ''}
    </div>`;
}

export function examplesHTML(tool) {
  const items = (tool.examples || [])
    .map((ex) => {
      const p = parseCommand(ex.cmd);
      if (p.error || p.tool !== tool) return '';
      return `<li><a href="${toolHref(tool, ex.cmd)}" data-example="${esc(ex.cmd)}"><span class="example-title">${esc(ex.title)}</span>${ex.why ? `<span class="example-why">${esc(ex.why)}</span>` : ''}<code class="example-cmd">${tokensHTML(buildTokens(tool, p.state))}</code></a></li>`;
    })
    .filter(Boolean);
  if (!items.length) return '';
  return `<details class="examples" open>
      <summary><h2>${esc(progName(tool))} examples</h2><span class="examples-count">${items.length} to try</span></summary>
      <p class="examples-note">Choose one to load it into the form, then change the file names to your own.</p>
      <ul class="examples-list">${items.join('')}</ul>
    </details>`;
}

export function toolHeadHTML(tool) {
  const cp = counterpartOf(tool);
  const kind = tool.catalog === 'modern' ? `New gdal CLI · ${MODERN_GROUP_LABELS[tool.category] || tool.category}` : CATEGORY_LABELS[tool.category] || tool.category;
  const badges = [
    tool.python ? `<span class="badge" title="Installed with GDAL’s Python bindings">Python script</span>` : '',
    tool.since ? `<span class="badge">GDAL ${esc(tool.since)}+</span>` : '',
  ].join('');
  return `<header class="tool-head">
      <p class="tool-kind">${esc(kind)}</p>
      <h1><code class="h1-prog">${esc(progName(tool))}</code><span class="h1-title">${esc(tool.title)}</span></h1>
      ${badges ? `<p class="tool-prog">${badges}</p>` : ''}
      <p class="tool-summary">${esc(tool.summary)}</p>
      ${tool.about ? `<details class="tool-about"><summary>When to use it</summary>${tool.about
        .split(/\n\n+/)
        .map((p) => `<p>${esc(p)}</p>`)
        .join('')}</details>` : ''}
      <p class="tool-links">${tool.docs ? `<a href="${esc(tool.docs)}" rel="noopener">GDAL documentation</a>` : ''}${cp ? `<a href="${toolHref(cp)}">${tool.catalog === 'classic' ? `Same job in the new CLI: ${esc(progName(cp))}` : `Classic equivalent: ${esc(cp.id)}`}</a>` : ''}</p>
    </header>`;
}

export function toolStaticHTML(tool) {
  const groups = [];
  if (tool.positionals.length) groups.push({ title: 'Inputs & outputs', fields: tool.positionals });
  groups.push(...tool.groups);
  const optionCount = tool.groups.reduce((n, g) => n + g.fields.length, 0);
  const how = recipesForTool(tool);
  const cp = counterpartOf(tool);
  const siblings = (tool.catalog === 'classic' ? store.classic : store.modern).filter((t) => t !== tool && t.category === tool.category).slice(0, 8);

  return `${toolHeadHTML(tool)}
    ${examplesHTML(tool)}
    <section class="ref" aria-labelledby="ref-h">
      <h2 id="ref-h">${esc(progName(tool))} options</h2>
      <p class="ref-intro">${optionCount} options, each explained below. Usage:</p>
      <pre class="usage"><code>${esc(usageLine(tool))}</code></pre>
      ${groups
        .map((g) => `<section class="group" data-expanded="true"><h2>${esc(g.title)}</h2>${g.fields.map(fieldRefHTML).join('')}</section>`)
        .join('')}
    </section>
    ${
      how.length || cp || siblings.length
        ? `<section class="related" aria-labelledby="rel-h"><h2 id="rel-h">Related</h2>
      ${how.length ? `<h3>How-to guides using ${esc(progName(tool))}</h3><ul>${how.map((r) => `<li><a href="${recipeHref(r)}">${esc(r.title)}</a></li>`).join('')}</ul>` : ''}
      ${cp ? `<h3>${tool.catalog === 'classic' ? 'In the new gdal CLI' : 'Classic equivalent'}</h3><ul><li><a href="${toolHref(cp)}"><code>${esc(progName(cp))}</code>: ${esc(cp.title)}</a></li></ul>` : ''}
      ${siblings.length ? `<h3>Similar tools</h3><ul>${siblings.map((t) => `<li><a href="${toolHref(t)}"><code>${esc(progName(t))}</code>: ${esc(t.title)}</a></li>`).join('')}</ul>` : ''}
    </section>`
        : ''
    }
    ${footerHTML()}`;
}

/* ---------- how-to pages ---------- */

export function howtoTitle(r) {
  return `${r.title} with GDAL`;
}

export function howtoHTML(r) {
  const p = parseCommand(r.cmd);
  const tool = p.tool;
  const tokens = buildTokens(tool, p.state);
  const rows = explain(tool, tokens).slice(1);
  const ps = renderText(tokens, 'powershell', true);
  const related = store.recipes.filter((x) => x !== r && x.category === r.category);
  const more = (tool.examples || []).filter((ex) => ex.cmd !== r.cmd).slice(0, 4);
  return `<article class="howto">
    <p class="tool-kind"><a href="how-to/">How-to guides</a> · ${esc(r.category)}</p>
    <h1>${esc(howtoTitle(r))}</h1>
    ${r.why ? `<p class="tool-summary">${esc(r.why)}</p>` : ''}

    <h2>The command</h2>
    <div class="sheet"><pre class="cmd static-cmd"><code>${tokensHTML(tokens)}</code></pre></div>
    <p class="howto-actions"><a class="solid-btn" href="${toolHref(tool, r.cmd)}">Open in the command builder</a> <span>Change the file names and options in a form, with every option explained.</span></p>

    <h2>What each part does</h2>
    <ol class="explain-static">
      <li><code class="tok tok-program">${esc(progName(tool))}</code><div><strong><a href="${toolHref(tool)}">${esc(tool.title)}</a></strong><p>${esc(tool.summary)}</p></div></li>
      ${rows
        .map(
          (x) => `<li><code class="tok tok-${x.role}">${esc(x.text)}</code><div><strong>${esc(x.label)}</strong><p>${esc(x.help)}${x.note ? ` <em>${esc(x.note)}</em>` : ''}</p></div></li>`,
        )
        .join('')}
    </ol>

    <h2>On Windows</h2>
    <p>The same command in PowerShell. Lines continue with a backtick instead of a backslash.</p>
    <pre class="usage"><code>${esc(ps)}</code></pre>

    <h2>Before you run it</h2>
    <p>You need GDAL installed. <code>${esc(progName(tool))} --version</code> tells you if it is. If not:</p>
    <ul>
      <li>macOS: <code>brew install gdal</code></li>
      <li>Ubuntu or Debian: <code>sudo apt install gdal-bin${tool.python ? ' python3-gdal' : ''}</code></li>
      <li>Any system with conda: <code>conda install -c conda-forge gdal</code></li>
      <li>Windows: the <a href="https://trac.osgeo.org/osgeo4w/" rel="noopener">OSGeo4W installer</a>, or QGIS, which includes GDAL</li>
    </ul>
    ${tool.catalog === 'modern' ? `<p>The <code>gdal</code> command needs GDAL 3.11 or newer.</p>` : ''}

    ${
      more.length
        ? `<h2>More ${esc(progName(tool))} examples</h2><ul class="examples-list">${more
            .map((ex) => {
              const q = parseCommand(ex.cmd);
              return `<li><a href="${toolHref(tool, ex.cmd)}"><span class="example-title">${esc(ex.title)}</span>${ex.why ? `<span class="example-why">${esc(ex.why)}</span>` : ''}<code class="example-cmd">${tokensHTML(buildTokens(tool, q.state))}</code></a></li>`;
            })
            .join('')}</ul><p><a href="${toolHref(tool)}">Every ${esc(progName(tool))} option, explained</a></p>`
        : `<p><a href="${toolHref(tool)}">Every ${esc(progName(tool))} option, explained</a></p>`
    }

    ${related.length ? `<h2>Related guides</h2><ul>${related.map((x) => `<li><a href="${recipeHref(x)}">${esc(howtoTitle(x))}</a></li>`).join('')}</ul>` : ''}
  </article>
  ${footerHTML()}`;
}

export function howtoIndexHTML() {
  return `<article class="howto">
    <h1>GDAL how-to guides</h1>
    <p class="tool-summary">Copy-ready GDAL and OGR commands for everyday GIS jobs, each with a plain-English explanation of every part.</p>
    <div class="recipe-cats">${recipeCatsHTML(store.recipes)}</div>
  </article>
  ${footerHTML()}`;
}

/* ---------- all-tools hub ---------- */

export function toolsIndexHTML() {
  const list = (items) =>
    `<ul class="tool-index">${items
      .map((t) => `<li><a href="${toolHref(t)}"><code>${esc(progName(t))}</code><span>${esc(t.title)}</span></a><p>${esc(t.summary)}</p></li>`)
      .join('')}</ul>`;
  const classic = [];
  for (const cat of CATEGORY_ORDER) {
    const items = store.classic.filter((t) => t.category === cat);
    if (items.length) classic.push(`<h3>${esc(CATEGORY_LABELS[cat])}</h3>${list(items)}`);
  }
  const modern = Object.entries(MODERN_GROUP_LABELS)
    .map(([g, label]) => {
      const items = store.modern.filter((t) => t.category === g);
      return items.length ? `<h3>${esc(label)}</h3>${list(items)}` : '';
    })
    .join('');
  return `<article class="howto">
    <h1>Every GDAL tool and command</h1>
    <p class="tool-summary">${store.classic.length} classic GDAL/OGR utilities and all ${store.modern.length} commands of the new <code>gdal</code> CLI (GDAL ${esc(store.gdalVersion)}), each with every option explained and worked examples.</p>
    <h2 id="classic">Classic tools</h2>
    ${classic.join('')}
    <h2 id="modern">New <code>gdal</code> command line</h2>
    ${modern}
  </article>
  ${footerHTML()}`;
}
