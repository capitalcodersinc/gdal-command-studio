// Searchable combobox used for CRS, format (driver) and KEY=VALUE option pickers.
import { store } from './data.js';

let crsList = null;
export async function loadCrs() {
  if (crsList) return crsList;
  const r = await fetch(new URL('../../data/crs.json', import.meta.url));
  crsList = r.ok ? (await r.json()).crs : [];
  return crsList;
}

let uid = 0;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Wrap an <input> with a suggestion list.
 * getItems(query) -> [{ value, label, detail, group }]
 * onPick(item) optional; default writes item.value into the input and fires 'input'.
 */
export function attachCombobox(input, getItems, { onPick, emptyText = 'No matches. You can still type any value.' } = {}) {
  const id = `cb-${++uid}`;
  const list = document.createElement('ul');
  list.className = 'combo-list';
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', id);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  // give the input its own positioned wrapper for the list
  const host = document.createElement('div');
  host.className = 'combo';
  if (input.parentElement) input.replaceWith(host);
  host.append(input, list);

  let items = [];
  let active = -1;

  function render() {
    items = getItems(input.value.trim()).slice(0, 80);
    if (!items.length) {
      list.innerHTML = `<li class="combo-empty">${esc(emptyText)}</li>`;
    } else {
      let lastGroup = null;
      list.innerHTML = items
        .map((it, i) => {
          const head = it.group && it.group !== lastGroup ? `<li class="combo-group" role="presentation">${esc(it.group)}</li>` : '';
          lastGroup = it.group;
          return `${head}<li role="option" id="${id}-${i}" data-i="${i}" aria-selected="${i === active}">
            <span class="combo-value">${esc(it.label ?? it.value)}</span>${it.detail ? `<span class="combo-detail">${esc(it.detail)}</span>` : ''}</li>`;
        })
        .join('');
    }
    open();
  }
  function open() {
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function close() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function move(d) {
    if (list.hidden) render();
    if (!items.length) return;
    active = (active + d + items.length) % items.length;
    for (const li of list.querySelectorAll('[role=option]')) li.setAttribute('aria-selected', li.dataset.i == active);
    const el = list.querySelector(`[data-i="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', `${id}-${active}`);
  }
  function pick(i) {
    const it = items[i];
    if (!it) return;
    if (onPick) onPick(it);
    else {
      input.value = it.value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    close();
  }

  input.addEventListener('focus', render);
  input.addEventListener('input', () => {
    active = -1;
    render();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[role=option]');
    if (li) {
      e.preventDefault();
      pick(+li.dataset.i);
    }
  });
  return { close, refresh: render };
}

function match(q, ...fields) {
  if (!q) return true;
  const hay = fields.join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

/* ---------- CRS ---------- */
export function crsItems(q) {
  const list = crsList || [];
  const qq = q.replace(/^epsg:?/i, '');
  const hits = list.filter((c) => match(qq || q, c.code, c.name, c.area || '', c.note || ''));
  const featured = hits.filter((c) => c.featured);
  const rest = hits.filter((c) => !c.featured);
  const fmt = (c, group) => ({
    value: c.code,
    label: `${c.code}  ${c.name}`,
    detail: c.note || shortArea(c.area),
    group,
  });
  const out = [...featured.map((c) => fmt(c, 'Common')), ...rest.map((c) => fmt(c, 'UTM & national grids'))];
  if (q && /^\d{4,6}$/.test(q) && !out.some((o) => o.value === `EPSG:${q}`)) {
    out.unshift({ value: `EPSG:${q}`, label: `EPSG:${q}`, detail: 'Use this EPSG code', group: 'Typed' });
  }
  return out;
}
function shortArea(a) {
  if (!a) return '';
  return a.length > 70 ? `${a.slice(0, 68).replace(/[\s;,-]+\S*$/, '')}…` : a;
}

/* ---------- drivers ---------- */
export function driverItems(q, { scope, write } = {}) {
  return store.drivers
    .filter((d) => !scope || d.scopes.includes(scope))
    .filter((d) => !write || d.caps.includes('create') || d.caps.includes('create_copy') || d.caps.includes('createcopy'))
    .filter((d) => match(q, d.name, d.long, (d.ext || []).join(' ')))
    .sort((a, b) => popularity(b.name) - popularity(a.name))
    .map((d) => ({
      value: d.name,
      label: `${d.name}  ${d.long}`,
      detail: d.ext?.length ? `.${d.ext.slice(0, 4).join(' .')}` : d.scopes.join(' & '),
      group: popularity(d.name) ? 'Most used' : 'All formats',
    }));
}
const POPULAR = ['GTiff', 'COG', 'GPKG', 'GeoJSON', 'ESRI Shapefile', 'FlatGeobuf', 'Parquet', 'VRT', 'PNG', 'JPEG', 'PostgreSQL', 'CSV', 'KML', 'netCDF', 'MBTiles', 'PMTiles', 'WEBP', 'OpenFileGDB', 'GeoJSONSeq', 'MEM'];
function popularity(name) {
  const i = POPULAR.indexOf(name);
  return i === -1 ? 0 : 100 - i;
}

/* ---------- KEY=VALUE ---------- */
export const CONFIG_OPTIONS = [
  { name: 'GDAL_CACHEMAX', desc: 'Block cache size in MB (or a percentage like 25%). More cache speeds up big warps and translations.' },
  { name: 'GDAL_NUM_THREADS', desc: 'Threads for compression and some drivers. ALL_CPUS uses every core.', values: ['ALL_CPUS'] },
  { name: 'GDAL_DISABLE_READDIR_ON_OPEN', desc: 'Stops GDAL listing the directory when opening a file. EMPTY_DIR makes cloud (/vsicurl/, /vsis3/) access much faster.', values: ['EMPTY_DIR', 'YES', 'NO'] },
  { name: 'CPL_VSIL_CURL_ALLOWED_EXTENSIONS', desc: 'Only request files with these extensions over HTTP, e.g. .tif,.tiff' },
  { name: 'GDAL_HTTP_MULTIRANGE', desc: 'Fetch several byte ranges per HTTP request.', values: ['YES', 'NO'] },
  { name: 'GDAL_HTTP_MERGE_CONSECUTIVE_RANGES', desc: 'Merge adjacent byte ranges into one request.', values: ['YES', 'NO'] },
  { name: 'GDAL_HTTP_MAX_RETRY', desc: 'How many times to retry a failed HTTP request.' },
  { name: 'GDAL_HTTP_RETRY_DELAY', desc: 'Seconds to wait between HTTP retries.' },
  { name: 'AWS_NO_SIGN_REQUEST', desc: 'Read public S3 buckets without credentials.', values: ['YES', 'NO'] },
  { name: 'AWS_REGION', desc: 'AWS region for /vsis3/ access.' },
  { name: 'AWS_PROFILE', desc: 'Named profile from ~/.aws/credentials.' },
  { name: 'CPL_DEBUG', desc: 'Print driver debug messages.', values: ['ON', 'OFF'] },
  { name: 'GTIFF_SRS_SOURCE', desc: 'When a GeoTIFF has both an EPSG code and custom parameters, which to trust.', values: ['EPSG', 'GEOKEYS'] },
  { name: 'OGR_SQLITE_SYNCHRONOUS', desc: 'OFF speeds up writing GeoPackage/SQLite at some risk if the process crashes.', values: ['OFF', 'ON'] },
  { name: 'PG_USE_COPY', desc: 'Use PostgreSQL COPY for faster loading.', values: ['YES', 'NO'] },
  { name: 'SHAPE_RESTORE_SHX', desc: 'Rebuild a missing or broken .shx index when opening a shapefile.', values: ['YES', 'NO'] },
  { name: 'SHAPE_ENCODING', desc: 'Character encoding of the .dbf, e.g. UTF-8 or ISO-8859-1. Empty string turns recoding off.' },
  { name: 'OGR_ORGANIZE_POLYGONS', desc: 'How rings are grouped into polygons. SKIP is fastest when the data is already valid.', values: ['DEFAULT', 'SKIP', 'ONLY_CCW', 'CCW_INNER_JUST_AFTER_CW_OUTER'] },
  { name: 'OGR_GEOJSON_MAX_OBJ_SIZE', desc: 'Largest single GeoJSON object in MB; 0 removes the limit.' },
  { name: 'OSR_DEFAULT_AXIS_MAPPING_STRATEGY', desc: 'TRADITIONAL_GIS_ORDER keeps longitude first for EPSG:4326.', values: ['TRADITIONAL_GIS_ORDER', 'AUTHORITY_COMPLIANT'] },
  { name: 'CHECK_DISK_FREE_SPACE', desc: 'Set to FALSE to skip the free-space check before writing.', values: ['TRUE', 'FALSE'] },
  { name: 'GDAL_PDF_DPI', desc: 'Resolution used when reading PDF files.' },
];

/** Options a driver accepts for a KEY=VALUE source. */
export function driverOptions(driver, source) {
  if (source === 'config') return CONFIG_OPTIONS;
  if (!driver) return [];
  const key = source === 'creation' ? 'co' : source === 'layer-creation' ? 'lco' : source === 'open' ? 'oo' : null;
  return key ? driver[key] || [] : [];
}

export function kvKeyItems(q, options) {
  return options
    .filter((o) => match(q, o.name, o.desc || ''))
    .map((o) => ({ value: o.name, label: o.name, detail: [o.desc, o.values ? o.values.join(' | ') : '', o.default ? `default ${o.default}` : ''].filter(Boolean).join(' — ') }));
}
