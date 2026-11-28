import { loadAll, store, findTool, CATEGORY_LABELS, CATEGORY_ORDER, MODERN_GROUP_LABELS, driverForPath } from './data.js';
import { buildTokens, renderText, layoutLines, quote, parseCommand, explain, emptyState, fieldHidden, SHELLS } from './command.js';
import { loadCrs, attachCombobox, crsItems, driverItems, driverOptions, kvKeyItems } from './pickers.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Tiny DOM builder: h('div.class#id', {attrs}, ...children) */
function h(sel, attrs, ...kids) {
  const [, tag = 'div', rest = ''] = /^([a-z0-9]+)?(.*)$/i.exec(sel);
  const el = document.createElement(tag);
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) m[1] === '.' ? el.classList.add(m[2]) : (el.id = m[2]);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(kid));
  return el;
}

const ui = {
  catalog: localStorage.getItem('gcs-catalog') || 'classic',
  shell: localStorage.getItem('gcs-shell') || guessShell(),
  multiline: localStorage.getItem('gcs-multiline') !== 'false',
  tool: null,
  state: null,
  parsed: null, // { unknown[] } from the last paste
  states: new Map(), // remembered form state per tool
};

function guessShell() {
  return /Win/.test(navigator.platform) ? 'powershell' : 'bash';
}

/* =========================================================
   Boot & routing
   ========================================================= */

async function boot() {
  try {
    await Promise.all([loadAll(), loadCrs()]);
  } catch (e) {
    $('#main').innerHTML = `<div class="loading is-error"><h1>The catalog didn't load</h1><p>${esc(e.message)}. If you opened index.html straight from disk, serve the folder instead, for example <code>python3 -m http.server</code>.</p></div>`;
    return;
  }
  $('.rail-foot').innerHTML = `${store.classic.length} classic tools and ${store.modern.length} <code>gdal</code> commands, from GDAL ${esc(store.gdalVersion)}.`;
  bindChrome();
  renderRail();
  route();
  window.addEventListener('hashchange', route);
}

function toolHref(tool, cmd) {
  const base = tool.catalog === 'modern' ? `#/${tool.program.join('/')}` : `#/tool/${encodeURIComponent(tool.id)}`;
  return cmd ? `${base}?cmd=${encodeURIComponent(cmd)}` : base;
}

let lastRouteHash = null;
function route() {
  if (location.hash === lastRouteHash) return;
  lastRouteHash = location.hash;
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  let tool = null;
  if (parts[0] === 'tool') tool = findTool('classic', parts[1]);
  else if (parts[0] === 'gdal') tool = findTool('modern', parts.join(' '));

  if (!tool) {
    ui.tool = null;
    renderHome();
    return;
  }
  let state = ui.states.get(tool.id) || emptyState();
  ui.parsed = null;
  if (params.get('cmd')) {
    const r = parseCommand(params.get('cmd'));
    if (r.tool === tool) {
      state = r.state;
      ui.parsed = r;
    }
  }
  if (ui.catalog !== tool.catalog) setCatalog(tool.catalog);
  openTool(tool, state);
}

function go(hash) {
  if (location.hash === hash) {
    lastRouteHash = null;
    route();
  } else location.hash = hash;
}

/* =========================================================
   Chrome: rail, header actions, paste dialog, theme
   ========================================================= */

function bindChrome() {
  for (const b of $$('.catalog-switch [data-catalog]')) b.addEventListener('click', () => setCatalog(b.dataset.catalog));
  setCatalog(ui.catalog);

  const search = $('.rail-search input');
  search.addEventListener('input', renderRail);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = $('.rail-list a');
      if (first) {
        first.click();
        search.blur();
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      e.preventDefault();
      openRail(true);
      search.focus();
    }
    if (e.key === 'Escape' && document.body.classList.contains('rail-open')) openRail(false);
  });

  $('.rail-toggle').addEventListener('click', () => openRail(!document.body.classList.contains('rail-open')));
  $('.rail-list').addEventListener('click', (e) => {
    if (e.target.closest('a')) openRail(false);
  });

  $('[data-action=theme]').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('gcs-theme', next);
  });

  const dlg = $('.paste-dialog');
  $('[data-action=paste]').addEventListener('click', () => openPaste());
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'open') return;
  });
  $('.paste-form').addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'open') return;
    const text = dlg.querySelector('textarea').value;
    const err = $('.paste-error', dlg);
    const r = parseCommand(text);
    if (r.error) {
      e.preventDefault();
      err.textContent = r.error;
      err.hidden = false;
      return;
    }
    err.hidden = true;
    openParsed(r, text);
  });
}

function openPaste(prefill = '') {
  const dlg = $('.paste-dialog');
  dlg.querySelector('textarea').value = prefill;
  $('.paste-error', dlg).hidden = true;
  dlg.showModal();
  dlg.querySelector('textarea').focus();
}

function openParsed(r, text) {
  ui.states.set(r.tool.id, r.state);
  const singleLine = renderText(buildTokens(r.tool, r.state), 'bash', false);
  lastRouteHash = null;
  ui.pendingParsed = r;
  location.hash = toolHref(r.tool, singleLine || text);
}

function openRail(open) {
  document.body.classList.toggle('rail-open', open);
  $('.rail-toggle').setAttribute('aria-expanded', open);
}

function setCatalog(c) {
  ui.catalog = c;
  localStorage.setItem('gcs-catalog', c);
  for (const b of $$('.catalog-switch [data-catalog]')) b.setAttribute('aria-selected', b.dataset.catalog === c);
  renderRail();
}

function renderRail() {
  const q = $('.rail-search input').value.trim().toLowerCase();
  const list = $('.rail-list');
  const matches = (t) => !q || q.split(/\s+/).every((w) => t.search.includes(w));
  const groups = [];
  if (q) {
    const a = store.classic.filter(matches);
    const b = store.modern.filter(matches);
    if (a.length) groups.push(['Classic tools', a]);
    if (b.length) groups.push(['New gdal CLI', b]);
  } else if (ui.catalog === 'classic') {
    for (const cat of [...CATEGORY_ORDER, ...new Set(store.classic.map((t) => t.category))]) {
      const items = store.classic.filter((t) => t.category === cat);
      if (items.length && !groups.some((g) => g[0] === (CATEGORY_LABELS[cat] || cat))) groups.push([CATEGORY_LABELS[cat] || cat, items]);
    }
  } else {
    for (const [g, label] of Object.entries(MODERN_GROUP_LABELS)) {
      const items = store.modern.filter((t) => t.category === g);
      if (items.length) groups.push([label, items]);
    }
  }
  if (!groups.length) {
    list.innerHTML = `<p class="rail-empty">No tool matches “${esc(q)}”. Try a task word like <em>reproject</em>, <em>clip</em> or <em>contour</em>.</p>`;
    return;
  }
  list.innerHTML = groups
    .map(
      ([title, items]) => `<section><h2>${esc(title)}</h2><ul>${items
        .map((t) => {
          const name = t.catalog === 'modern' ? t.program.slice(1).join(' ') : t.id;
          const current = ui.tool === t ? ' aria-current="page"' : '';
          return `<li><a href="${toolHref(t)}"${current}><span class="rail-title">${esc(t.title)}</span><code>${esc(name)}</code></a></li>`;
        })
        .join('')}</ul></section>`,
    )
    .join('');
}

/* =========================================================
   Home
   ========================================================= */

function renderHome() {
  document.title = 'GDAL Command Studio — build GDAL commands you can read';
  document.body.dataset.view = 'home';
  renderRail();
  const main = $('#main');
  const recipes = store.recipes;
  const cats = [...new Set(recipes.map((r) => r.category))];
  main.innerHTML = `
    <section class="hero">
      <h1>Build GDAL commands you can read.</h1>
      <p class="lede">Pick a tool, fill in a form, and watch the command write itself, with every flag explained in plain English. Nothing is uploaded and nothing runs here: copy the command and run it on your own machine.</p>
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
        <a class="solid-btn" href="#/tool/gdalwarp?cmd=${encodeURIComponent('gdalwarp -t_srs EPSG:3857 -r bilinear dem.tif dem_3857.tif')}">Open this example</a>
        <button class="text-btn" type="button" data-action="paste-hero">Read a command you already have</button>
      </div>
    </section>

    <section class="recipes" aria-labelledby="recipes-h">
      <div class="section-head">
        <h2 id="recipes-h">Start from a common job</h2>
        <label class="filter"><span class="sr-only">Filter jobs</span><input type="search" placeholder="Filter jobs, e.g. clip or shapefile" autocomplete="off"></label>
      </div>
      <div class="recipe-cats">
        ${cats
          .map(
            (c) => `<section class="recipe-cat"><h3>${esc(c)}</h3><ul>${recipes
              .filter((r) => r.category === c)
              .map((r) => recipeItem(r))
              .join('')}</ul></section>`,
          )
          .join('')}
      </div>
    </section>

    <section class="catalogs" aria-labelledby="cat-h">
      <h2 id="cat-h">Two ways to call GDAL</h2>
      <div class="catalog-cols">
        <div>
          <h3>Classic tools</h3>
          <p><code>gdal_translate</code>, <code>gdalwarp</code>, <code>ogr2ogr</code> and the rest. These are in every tutorial and every GDAL install. Each one here is documented option by option in plain English.</p>
          <button class="text-btn" type="button" data-show="classic">Browse ${store.classic.length} classic tools</button>
        </div>
        <div>
          <h3>New <code>gdal</code> command line</h3>
          <p>GDAL 3.11 added one program with consistent subcommands, such as <code>gdal raster reproject</code> and <code>gdal vector clip</code>. This catalog is generated from GDAL ${esc(store.gdalVersion)} itself, so it lists every option exactly as GDAL defines it.</p>
          <button class="text-btn" type="button" data-show="modern">Browse ${store.modern.length} gdal commands</button>
        </div>
      </div>
    </section>

    <footer class="site-foot">
      <p>GDAL Command Studio is free and open source under the MIT licence. It isn't affiliated with the GDAL project or OSGeo. <a href="https://gdal.org" target="_blank" rel="noopener">GDAL</a> is the work of its many contributors.</p>
      <p><a href="https://github.com/capitalcodersinc/gdal-command-studio" target="_blank" rel="noopener">Source and issues on GitHub</a> · <a href="https://github.com/capitalcodersinc/gdal-command-studio/blob/main/CONTRIBUTING.md" target="_blank" rel="noopener">Improve an explanation</a></p>
    </footer>`;
  renderDockEmpty();

  $('[data-action=paste-hero]', main).addEventListener('click', () => openPaste());
  for (const b of $$('[data-show]', main))
    b.addEventListener('click', () => {
      setCatalog(b.dataset.show);
      openRail(true);
      $('.rail-list a')?.focus();
    });
  const filter = $('.recipes .filter input', main);
  filter.addEventListener('input', () => {
    const q = filter.value.trim().toLowerCase();
    for (const li of $$('.recipe', main)) li.hidden = q && !li.dataset.search.includes(q);
    for (const sec of $$('.recipe-cat', main)) sec.hidden = !$$('.recipe:not([hidden])', sec).length;
  });
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function recipeItem(r) {
  const parsed = parseCommand(r.cmd);
  if (parsed.error) return '';
  const tokens = buildTokens(parsed.tool, parsed.state);
  const preview = tokens.map((t) => `<span class="tok tok-${t.role}">${esc(quote(t.text, 'bash'))}</span>`).join(' ');
  const search = `${r.title} ${r.why || ''} ${r.cmd}`.toLowerCase();
  return `<li class="recipe" data-search="${esc(search)}"><a href="${toolHref(parsed.tool, r.cmd)}">
    <span class="recipe-title">${esc(r.title)}</span>
    ${r.why ? `<span class="recipe-why">${esc(r.why)}</span>` : ''}
    <code class="recipe-cmd">${preview}</code></a></li>`;
}

/* =========================================================
   Tool view
   ========================================================= */

function openTool(tool, state) {
  ui.tool = tool;
  ui.state = state;
  ui.states.set(tool.id, state);
  if (ui.pendingParsed?.tool === tool) {
    ui.parsed = ui.pendingParsed;
    ui.pendingParsed = null;
  }
  document.body.dataset.view = 'tool';
  document.title = `${tool.title} · ${tool.catalog === 'modern' ? tool.program.join(' ') : tool.id} — GDAL Command Studio`;
  renderRail();
  renderToolForm();
  renderDock();
  updateCommand();
  $('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
  $('.rail-list [aria-current]')?.scrollIntoView({ block: 'nearest' });
}

function renderToolForm() {
  const { tool } = ui;
  const main = $('#main');
  main.innerHTML = '';
  const progName = tool.catalog === 'modern' ? tool.program.join(' ') : tool.id;
  const counterpart =
    tool.counterpart &&
    (tool.catalog === 'classic' ? findTool('modern', tool.counterpart) : findTool('classic', tool.counterpart) || findTool('classic', `${tool.counterpart}.py`));

  const head = h(
    'header.tool-head',
    h('p.tool-kind', tool.catalog === 'modern' ? `New gdal CLI · ${MODERN_GROUP_LABELS[tool.category] || tool.category}` : CATEGORY_LABELS[tool.category] || tool.category),
    h('h1', tool.title),
    h('p.tool-prog', h('code', progName), tool.python ? h('span.badge', { title: 'Installed with GDAL’s Python bindings' }, 'Python script') : null, tool.since ? h('span.badge', `GDAL ${tool.since}+`) : null),
    h('p.tool-summary', tool.summary),
    tool.about
      ? h('details.tool-about', h('summary', 'When to use it'), ...tool.about.split(/\n\n+/).map((p) => h('p', p)))
      : null,
    h(
      'p.tool-links',
      tool.docs ? h('a', { href: tool.docs, target: '_blank', rel: 'noopener' }, 'GDAL documentation') : null,
      counterpart
        ? h('a', { href: toolHref(counterpart) }, tool.catalog === 'classic' ? `Same job in the new CLI: ${counterpart.program.join(' ')}` : `Classic equivalent: ${counterpart.id}`)
        : null,
    ),
  );
  main.append(head);

  if (ui.parsed?.unknown?.length) {
    main.append(
      h(
        'p.notice',
        `This app doesn't know ${ui.parsed.unknown.length === 1 ? 'one flag' : `${ui.parsed.unknown.length} flags`} from your command (${ui.parsed.unknown.join(', ')}). ${ui.parsed.unknown.length === 1 ? 'It is' : 'They are'} kept as typed under Extra arguments.`,
      ),
    );
  }

  const finder = h('input', { type: 'search', placeholder: `Find an option in ${progName}`, autocomplete: 'off', spellcheck: false });
  main.append(h('label.option-finder', h('span.sr-only', 'Find an option'), finder));
  finder.addEventListener('input', () => filterOptions(finder.value));

  const leading = tool.positionals.filter((p) => p.leading);
  const files = tool.positionals.filter((p) => !p.leading);
  if (leading.length || files.length) {
    const sec = h('section.group.group-files', { 'data-expanded': 'true' }, h('h2', files.length ? 'Inputs & outputs' : 'Mode'));
    for (const f of [...leading, ...files]) sec.append(renderField(f));
    main.append(sec);
  }

  for (const g of tool.groups) {
    const fields = g.fields;
    const essential = fields.filter((f) => f.essential);
    const sec = h('section.group', { 'data-expanded': essential.length === 0 && fields.length <= 3 ? 'true' : 'false' });
    sec.append(h('h2', g.title));
    for (const f of fields) {
      const el = renderField(f);
      if (!f.essential) el.classList.add('more');
      sec.append(el);
    }
    const more = fields.length - essential.length;
    if (more > 0 && sec.dataset.expanded !== 'true') {
      const btn = h('button.more-btn', { type: 'button', 'aria-expanded': 'false' }, essential.length ? `Show ${more} more option${more > 1 ? 's' : ''}` : `Show ${more} option${more > 1 ? 's' : ''}`);
      btn.addEventListener('click', () => {
        const open = sec.dataset.expanded !== 'true';
        sec.dataset.expanded = open;
        btn.setAttribute('aria-expanded', open);
        btn.textContent = open ? 'Show fewer' : essential.length ? `Show ${more} more option${more > 1 ? 's' : ''}` : `Show ${more} option${more > 1 ? 's' : ''}`;
      });
      sec.append(btn);
    }
    main.append(sec);
  }

  // Extra arguments
  const extra = h('textarea', { rows: 2, spellcheck: false, placeholder: '-flag value', value: ui.state.extra || '' });
  extra.value = ui.state.extra || '';
  extra.addEventListener('input', () => {
    ui.state.extra = extra.value;
    updateCommand();
  });
  main.append(
    h(
      'section.group.group-extra',
      { 'data-expanded': 'true' },
      h('h2', 'Extra arguments'),
      h('div.field', { 'data-key': 'extra' }, h('p.field-help', 'Anything else to add as typed, for options this form doesn’t cover yet. Goes before the file names.'), extra),
    ),
  );
  refreshVisibility();
}

function filterOptions(q) {
  q = q.trim().toLowerCase();
  const main = $('#main');
  main.classList.toggle('is-filtering', !!q);
  for (const el of $$('.field[data-key]', main)) {
    const f = ui.tool.fieldsByKey.get(el.dataset.key);
    if (!f) continue;
    const hay = `${f.label} ${f.flag || ''} ${f.aliases.join(' ')} ${f.help} ${f.tip || ''}`.toLowerCase();
    el.classList.toggle('no-match', !!q && !q.split(/\s+/).every((w) => hay.includes(w)));
  }
  for (const sec of $$('.group', main)) {
    sec.classList.toggle('no-match', !!q && !$$('.field:not(.no-match)', sec).length);
  }
}

/* ---------- fields ---------- */

const occs = (key) => ui.state.values[key] || [];

function fieldIsSet(f) {
  return occs(f.key).some((o) => (f.args.length ? o.some((v) => v !== '' && v != null) : true));
}

function renderField(f) {
  const el = h('div.field', { 'data-key': f.key });
  if (f.positional) el.classList.add(`field-${f.kind}`);
  const id = `f-${f.key.replace(/[^a-z0-9]/gi, '_')}`;
  const isSwitch = !f.args.length;
  const optionalArgs = f.args.length > 0 && f.args.every((a) => a.optional) && !f.positional;

  const flagLabel = f.positional ? (f.leading ? 'mode' : f.kind === 'output' ? 'output' : f.kind === 'input' ? 'input' : 'value') : f.flag;
  const head = h(
    'div.field-head',
    h('label', { for: id }, f.label),
    h('code.flag', { title: f.aliases.length ? `Also written ${f.aliases.join(', ')}` : null }, flagLabel),
    f.required && !f.args.every((a) => a.optional) ? h('span.req', 'Required') : null,
  );
  el.append(head);
  if (isSwitch) {
    const sw = h('input.switch', { type: 'checkbox', id, checked: fieldIsSet(f), role: 'switch' });
    sw.addEventListener('change', () => {
      ui.state.values[f.key] = sw.checked ? [[]] : [];
      onFieldChange(f);
    });
    head.append(sw);
  }
  if (optionalArgs) {
    // the flag works on its own; values are extra
    const sw = h('input.switch', { type: 'checkbox', checked: occs(f.key).length > 0, role: 'switch', 'aria-label': `Use ${f.flag}` });
    sw.addEventListener('change', () => {
      ui.state.values[f.key] = sw.checked ? [[]] : [];
      el.classList.toggle('opt-off', !sw.checked);
      onFieldChange(f);
    });
    head.append(sw);
    el.classList.toggle('opt-off', !occs(f.key).length);
  }
  if (f.help) el.append(h('p.field-help', f.help));
  if (!isSwitch) el.append(renderOccurrences(f, id));
  if (f.tip) el.append(h('p.field-tip', h('span.tip-mark', { 'aria-hidden': 'true' }, 'Tip'), f.tip));
  if (f.gdalDesc && f.gdalDesc !== f.help) el.append(h('p.field-gdal', `GDAL says: ${f.gdalDesc}`));
  el.append(h('p.field-warn', { hidden: true, role: 'status' }));
  el.classList.toggle('is-set', fieldIsSet(f));
  return el;
}

function renderOccurrences(f, id) {
  const box = h('div.occurrences');
  const draw = () => {
    box.innerHTML = '';
    let list = occs(f.key);
    if (!list.length) list = [[]];
    list.forEach((occ, oi) => {
      const row = h('div.occ', { 'data-args': f.args.length });
      f.args.forEach((a, ai) => row.append(renderArg(f, a, oi, ai, oi === 0 && ai === 0 ? id : null)));
      if (f.repeat && list.length > 1) {
        const rm = h('button.icon-btn.occ-remove', { type: 'button', title: 'Remove this one' }, h('span.sr-only', 'Remove'), '×');
        rm.addEventListener('click', () => {
          ui.state.values[f.key] = occs(f.key).filter((_, i) => i !== oi);
          draw();
          onFieldChange(f);
        });
        row.append(rm);
      }
      box.append(row);
    });
    if (f.repeat) {
      const add = h('button.add-btn', { type: 'button' }, f.positional ? `Add another ${f.label.toLowerCase().replace(/\(s\)$/, '')}` : 'Add another');
      add.addEventListener('click', () => {
        const cur = occs(f.key).length ? occs(f.key) : [[]];
        ui.state.values[f.key] = [...cur, []];
        draw();
        $$('.occ', box).at(-1)?.querySelector('input, select, textarea')?.focus();
      });
      box.append(add);
    }
  };
  draw();
  return box;
}

function setValue(f, oi, ai, v) {
  const list = (ui.state.values[f.key] ||= []);
  while (list.length <= oi) list.push([]);
  const occ = list[oi];
  while (occ.length <= ai) occ.push('');
  occ[ai] = v;
  onFieldChange(f);
}

function renderArg(f, a, oi, ai, id) {
  const value = occs(f.key)[oi]?.[ai] ?? '';
  const wrap = h('div.arg', { 'data-type': a.type });
  if (f.args.length > 1) wrap.append(h('span.arg-label', a.label + (a.optional ? ' (optional)' : '')));
  const set = (v) => setValue(f, oi, ai, v);
  const placeholder = a.placeholder || (f.defaultValue != null && f.defaultValue !== '' && typeof f.defaultValue !== 'boolean' ? `Default: ${f.defaultValue}` : '');

  if (a.type === 'enum' && f.leading && a.choices.length <= 9) {
    const group = h('div.segmented', { role: 'radiogroup', 'aria-label': f.label, id });
    const note = h('p.choice-help');
    const showNote = (v) => (note.textContent = a.choiceHelp?.[v] || '');
    for (const c of a.choices) {
      const r = h('input', { type: 'radio', name: id || `${f.key}-${oi}`, value: c, checked: c === value, id: `${id}-${c}` });
      r.addEventListener('change', () => {
        set(c);
        showNote(c);
      });
      group.append(h('label.seg', r, h('span', c)));
    }
    showNote(value);
    wrap.append(group, note);
    return wrap;
  }
  if (a.type === 'enum') {
    const sel = h('select', { id }, h('option', { value: '' }, f.defaultValue != null && f.defaultValue !== '' ? `Default (${f.defaultValue})` : 'Not set'));
    for (const c of a.choices || []) sel.append(h('option', { value: c, selected: c === value }, c));
    if (value && !(a.choices || []).includes(value)) sel.append(h('option', { value, selected: true }, value));
    const note = h('p.choice-help');
    const showNote = () => (note.textContent = a.choiceHelp?.[sel.value] || '');
    sel.addEventListener('change', () => {
      set(sel.value);
      showNote();
    });
    showNote();
    wrap.append(sel, note);
    return wrap;
  }
  if (a.type === 'sql') {
    const ta = h('textarea.code', { id, rows: 3, spellcheck: false, placeholder: placeholder || 'SELECT * FROM layer WHERE …' });
    ta.value = value;
    ta.addEventListener('input', () => set(ta.value));
    wrap.append(ta);
    return wrap;
  }
  if (a.type === 'kv') return renderKv(f, a, oi, ai, id, value, set, wrap);

  const input = h('input', {
    id,
    type: 'text',
    value,
    placeholder: placeholder || (a.type === 'file' ? (f.kind === 'output' ? 'output file' : 'path, URL or connection') : ''),
    spellcheck: false,
    autocomplete: 'off',
  });
  input.value = value;
  if (a.type === 'number') input.inputMode = 'decimal';
  if (['file', 'expr', 'crs', 'driver', 'bands'].includes(a.type)) input.classList.add('code');
  input.addEventListener('input', () => set(input.value));
  wrap.append(input);

  if (a.type === 'number') {
    input.addEventListener('input', () => {
      const v = input.value.trim();
      const n = Number(v);
      let bad = v !== '' && /^-?[\d.eE+-]+$/.test(v) && Number.isNaN(n);
      if (!bad && v !== '' && !Number.isNaN(n)) bad = (a.min != null && n < a.min) || (a.max != null && n > a.max) || (a.integer && !Number.isInteger(n));
      input.toggleAttribute('aria-invalid', bad);
    });
    if (a.min != null || a.max != null) wrap.append(h('span.arg-range', a.min != null && a.max != null ? `${a.min} to ${a.max}` : a.min != null ? `at least ${a.min}` : `at most ${a.max}`));
  }
  if (a.type === 'crs') {
    attachCombobox(input, crsItems, { emptyText: 'Type an EPSG code, a PROJ string, or a file with a CRS.' });
  }
  if (a.type === 'driver') {
    const isInput = /^(-if|--if|--input-format)$/.test(f.flag || '');
    const scope = a.scope || (ui.tool.category === 'vector' || /^ogr/.test(ui.tool.id) ? 'vector' : ui.tool.category === 'raster' || /^gdal/.test(ui.tool.id) ? null : null);
    attachCombobox(input, (q) => driverItems(q, { scope, write: !isInput }));
  }
  if (a.type === 'file' && f.kind === 'output') {
    const hint = h('p.arg-hint');
    const upd = () => {
      const d = driverForPath(input.value);
      const fmtSet = outputFormatValue();
      hint.textContent = d && !fmtSet ? `Writes ${d.long} (${d.name}), going by the extension.` : '';
    };
    input.addEventListener('input', upd);
    upd();
    wrap.append(hint);
  }
  return wrap;
}

function renderKv(f, a, oi, ai, id, value, set, wrap) {
  const eq = value.indexOf('=');
  const key = h('input.code.kv-key', { id, type: 'text', placeholder: 'KEY', spellcheck: false, autocomplete: 'off' });
  const val = h('input.code.kv-val', { type: 'text', placeholder: 'value', spellcheck: false, autocomplete: 'off' });
  key.value = eq === -1 ? value : value.slice(0, eq);
  val.value = eq === -1 ? '' : value.slice(eq + 1);
  const desc = h('p.kv-desc');
  const source = a.source || guessKvSource(f);
  const opts = () => driverOptions(kvDriver(source), source);
  const describe = () => {
    const o = opts().find((x) => x.name.toLowerCase() === key.value.trim().toLowerCase());
    desc.textContent = o ? [o.desc, o.values ? `Values: ${o.values.join(', ')}` : '', o.default ? `Default: ${o.default}` : ''].filter(Boolean).join('. ') : '';
  };
  const write = () => {
    const k = key.value.trim();
    set(k || val.value ? `${k}=${val.value}` : '');
    describe();
  };
  key.addEventListener('input', write);
  val.addEventListener('input', write);
  const row = h('div.kv', key, h('span.kv-eq', '='), val);
  attachCombobox(key, (q) => kvKeyItems(q, opts()), {
    emptyText: source === 'config' ? 'Type any GDAL configuration option.' : kvDriver(source) ? `No matching options for ${kvDriver(source).name}.` : 'Choose an output format (or name the output file) to see its options.',
    onPick: (it) => {
      key.value = it.value;
      write();
      val.focus();
    },
  });
  attachCombobox(val, (q) => {
    const o = opts().find((x) => x.name.toLowerCase() === key.value.trim().toLowerCase());
    return (o?.values || []).filter((v) => !q || v.toLowerCase().includes(q.toLowerCase())).map((v) => ({ value: v }));
  }, { emptyText: 'Type a value.' });
  const ctx = h('p.kv-ctx');
  key.addEventListener('focus', () => {
    const d = kvDriver(source);
    ctx.textContent = source === 'config' ? '' : d ? `Suggestions are ${d.long} (${d.name}) ${source === 'open' ? 'open' : source === 'layer-creation' ? 'layer' : 'creation'} options.` : '';
  });
  wrap.append(row, desc, ctx);
  describe();
  return wrap;
}

function guessKvSource(f) {
  const fl = (f.flag || '').toLowerCase();
  if (/lco|layer-creation/.test(fl)) return 'layer-creation';
  if (/co$|creation/.test(fl)) return 'creation';
  if (/oo|open/.test(fl)) return 'open';
  return 'config';
}

function outputFormatValue() {
  const { tool, state } = ui;
  for (const f of tool.fieldsByKey.values()) {
    if (f.positional || !f.args[0] || f.args[0].type !== 'driver') continue;
    if (/^(-if|--if|--input-format)$/.test(f.flag)) continue;
    const v = state.values[f.key]?.[0]?.[0];
    if (v) return v;
  }
  return null;
}

function kvDriver(source) {
  const { tool, state } = ui;
  if (source === 'open') {
    const f = [...tool.fieldsByKey.values()].find((x) => /^(-if|--if|--input-format)$/.test(x.flag || ''));
    const v = f && state.values[f.key]?.[0]?.[0];
    if (v) return store.driverByName.get(v.toLowerCase()) || null;
    const inp = tool.positionals.find((p) => p.kind === 'input');
    return driverForPath(inp && state.values[inp.key]?.[0]?.[0]);
  }
  const fmt = outputFormatValue();
  if (fmt) return store.driverByName.get(fmt.toLowerCase()) || null;
  const out = tool.positionals.find((p) => p.kind === 'output');
  let path = out && state.values[out.key]?.[0]?.[0];
  if (!path) {
    const o = tool.fieldsByKey.get('-o');
    path = o && state.values['-o']?.[0]?.[0];
  }
  return driverForPath(path, tool.category === 'vector' ? 'vector' : null);
}

function onFieldChange(f) {
  const el = $(`.field[data-key="${CSS.escape(f.key)}"]`);
  el?.classList.toggle('is-set', fieldIsSet(f));
  if (f.leading) refreshVisibility();
  updateCommand();
}

function refreshVisibility() {
  for (const el of $$('#main .field[data-key]')) {
    const f = ui.tool.fieldsByKey.get(el.dataset.key);
    if (f) el.classList.toggle('mode-hidden', fieldHidden(ui.tool, f, ui.state));
  }
  for (const sec of $$('#main .group')) sec.classList.toggle('mode-hidden', !$$('.field:not(.mode-hidden)', sec).length);
}

/* =========================================================
   Dock: the live command + explanation
   ========================================================= */

function renderDockEmpty() {
  $('.dock').innerHTML = `<div class="dock-inner dock-empty">
    <h2 class="dock-title">Your command</h2>
    <p>Choose a tool or a job to start. The command builds here as you fill in the form, with each part explained underneath.</p>
    <div class="legend" aria-label="Colour key">
      <span><i class="tok-program"></i>Tool</span><span><i class="tok-flag"></i>Option</span><span><i class="tok-value"></i>Value</span><span><i class="tok-input"></i>Input</span><span><i class="tok-output"></i>Output</span>
    </div>
  </div>`;
}

function renderDock() {
  const dock = $('.dock');
  dock.innerHTML = `<div class="dock-inner">
    <div class="dock-bar">
      <h2 class="dock-title">Your command</h2>
      <button class="icon-btn dock-expand" type="button" aria-expanded="false" title="Show explanation"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg><span class="sr-only">Show explanation</span></button>
    </div>
    <div class="dock-controls">
      <div class="segmented small" role="radiogroup" aria-label="Shell">
        ${Object.entries(SHELLS)
          .map(([k, s]) => `<label class="seg"><input type="radio" name="shell" value="${k}" ${k === ui.shell ? 'checked' : ''}><span>${s.label}</span></label>`)
          .join('')}
      </div>
      <label class="check"><input type="checkbox" name="multiline" ${ui.multiline ? 'checked' : ''}> One option per line</label>
    </div>
    <div class="sheet">
      <pre class="cmd" tabindex="0" aria-label="Generated command"></pre>
    </div>
    <div class="dock-actions">
      <button class="solid-btn" type="button" data-act="copy">Copy command</button>
      <button class="text-btn" type="button" data-act="link">Copy link</button>
      <button class="text-btn" type="button" data-act="edit">Edit as text</button>
      <button class="text-btn danger" type="button" data-act="reset">Clear form</button>
    </div>
    <ul class="warnings"></ul>
    <section class="explain" aria-label="What each part does"><h3>What each part does</h3><ol></ol></section>
  </div>`;

  for (const r of $$('input[name=shell]', dock))
    r.addEventListener('change', () => {
      ui.shell = r.value;
      localStorage.setItem('gcs-shell', r.value);
      updateCommand();
    });
  $('input[name=multiline]', dock).addEventListener('change', (e) => {
    ui.multiline = e.target.checked;
    localStorage.setItem('gcs-multiline', ui.multiline);
    updateCommand();
  });
  $('[data-act=copy]', dock).addEventListener('click', async () => {
    await copy(renderText(buildTokens(ui.tool, ui.state), ui.shell, ui.multiline));
    toast('Command copied');
  });
  $('[data-act=link]', dock).addEventListener('click', async () => {
    await copy(location.href);
    toast('Link copied. It opens this form filled in.');
  });
  $('[data-act=edit]', dock).addEventListener('click', () => openPaste(renderText(buildTokens(ui.tool, ui.state), ui.shell, true)));
  $('[data-act=reset]', dock).addEventListener('click', () => {
    ui.state = emptyState();
    ui.states.set(ui.tool.id, ui.state);
    ui.parsed = null;
    renderToolForm();
    updateCommand();
    toast('Form cleared');
  });
  const expand = $('.dock-expand', dock);
  expand.addEventListener('click', () => {
    const open = !dock.classList.contains('is-open');
    dock.classList.toggle('is-open', open);
    expand.setAttribute('aria-expanded', open);
  });

  // linking tokens <-> fields
  const pre = $('.cmd', dock);
  pre.addEventListener('mouseover', (e) => link(e.target.closest('[data-key]')?.dataset.key));
  pre.addEventListener('mouseleave', () => link(null));
  pre.addEventListener('click', (e) => focusField(e.target.closest('[data-key]')?.dataset.key));
  $('.explain ol', dock).addEventListener('mouseover', (e) => link(e.target.closest('[data-key]')?.dataset.key));
  $('.explain ol', dock).addEventListener('mouseleave', () => link(null));
  $('.explain ol', dock).addEventListener('click', (e) => focusField(e.target.closest('[data-key]')?.dataset.key));
  const main = $('#main');
  main.addEventListener('focusin', (e) => link(e.target.closest('.field')?.dataset.key, true));
  main.addEventListener('mouseover', (e) => {
    if (!main.contains(document.activeElement) || document.activeElement === main) link(e.target.closest('.field')?.dataset.key, true);
  });
}

function link(key, fromForm = false) {
  for (const el of $$('.is-linked')) el.classList.remove('is-linked');
  if (!key) return;
  for (const el of $$(`.dock [data-key="${CSS.escape(key)}"]`)) el.classList.add('is-linked');
  if (!fromForm) $(`#main .field[data-key="${CSS.escape(key)}"]`)?.classList.add('is-linked');
}

function focusField(key) {
  if (!key) return;
  const el = $(`#main .field[data-key="${CSS.escape(key)}"]`);
  if (!el) return;
  const sec = el.closest('.group');
  if (sec && sec.dataset.expanded !== 'true' && el.classList.contains('more')) {
    sec.dataset.expanded = 'true';
    const b = $('.more-btn', sec);
    if (b) {
      b.setAttribute('aria-expanded', 'true');
      b.textContent = 'Show fewer';
    }
  }
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
  el.querySelector('input:not([type=radio]), select, textarea, input')?.focus({ preventScroll: true });
}

let urlTimer = null;
function updateCommand() {
  const { tool, state } = ui;
  if (!tool) return;
  const tokens = buildTokens(tool, state);
  const pre = $('.dock .cmd');
  if (!pre) return;
  const span = (t) => `<span class="tok tok-${t.role}"${t.key ? ` data-key="${esc(t.key)}"` : ''}>${esc(quote(t.text, ui.shell))}</span>`;
  if (ui.multiline) {
    const lines = layoutLines(tokens);
    const cont = SHELLS[ui.shell].cont.trim();
    pre.innerHTML = lines
      .map((l, i) => `<span class="line${i ? ' indent' : ''}">${l.map(span).join(' ')}${i < lines.length - 1 ? ` <span class="cont">${esc(cont)}</span>` : ''}</span>`)
      .join('');
  } else {
    pre.innerHTML = tokens.map(span).join(' ');
  }

  // warnings
  const warns = [];
  for (const p of tool.fieldsByKey.values()) {
    if ((p.required || (p.positional && p.modes)) && !fieldIsSet(p) && !fieldHidden(tool, p, state) && !p.args.every((a) => a.optional))
      warns.push({ key: p.key, text: p.positional ? `Add ${article(p.label)}.` : `Set ${p.flag} (${p.label.toLowerCase()}). This tool needs it.` });
  }
  for (const f of tool.fieldsByKey.values()) {
    if (f.positional || !fieldIsSet(f) || fieldHidden(tool, f, state)) continue;
    const clash = (f.conflicts || []).map((c) => tool.flagIndex.get(c)).filter((c) => c && fieldIsSet(c) && c.key > f.key);
    for (const c of clash) warns.push({ key: f.key, text: `${f.flag} and ${c.flag} can’t be used together.` });
  }
  for (const el of $$('#main .field-warn')) el.hidden = true;
  for (const w of warns) {
    const el = $(`#main .field[data-key="${CSS.escape(w.key)}"] .field-warn`);
    if (el && w.text.includes('together')) {
      el.textContent = w.text;
      el.hidden = false;
    }
  }
  $('.dock .warnings').innerHTML = warns.map((w) => `<li data-key="${esc(w.key)}">${esc(w.text)}</li>`).join('');
  $('.dock .warnings').onclick = (e) => focusField(e.target.closest('[data-key]')?.dataset.key);

  // explanation
  const rows = explain(tool, tokens);
  $('.dock .explain ol').innerHTML = rows
    .map(
      (r) => `<li data-key="${esc(r.key || '')}" class="ex-${r.role}">
        <code class="tok tok-${r.role === 'mode' ? 'mode' : r.role}">${esc(r.text)}</code>
        <div><strong>${esc(r.label)}</strong><p>${esc(r.help)}${r.note ? ` <em>${esc(r.note)}</em>` : ''}</p></div></li>`,
    )
    .join('');
  $('.dock .explain').hidden = rows.length <= 1;

  // keep the URL shareable
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const cmd = renderText(tokens, 'bash', false);
    const hash = toolHref(tool, tokens.length > tool.program.length ? cmd : '');
    if (location.hash !== hash) {
      history.replaceState(null, '', hash);
      lastRouteHash = location.hash;
    }
  }, 250);
}

function article(label) {
  const l = label.charAt(0).toLowerCase() + label.slice(1);
  return /^[aeiou]/i.test(l) ? `an ${l}` : `a ${l}`;
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

let toastTimer;
function toast(msg) {
  const t = $('.toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

boot();
