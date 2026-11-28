// Loads the catalogs and normalises classic + modern tools into one shape:
//
// Tool  { id, catalog, program[], title, summary, about, docs, counterpart, category,
//         positionals: Field[], groups: [{ title, fields: Field[] }], fieldsByKey, flagIndex }
// Field { key, flag, aliases[], label, help, tip, essential, repeat, required,
//         args: Arg[], positional, kind, pack, joiner, modes, conflicts, defaultValue }
// Arg   { name, label, type, choices, choiceHelp, scope, source, optional, placeholder, min, max, integer }

const BASE = new URL('../../data/', import.meta.url);

async function getJSON(path) {
  const r = await fetch(new URL(path, BASE));
  if (!r.ok) throw new Error(`Couldn't load ${path} (${r.status})`);
  return r.json();
}

export const CATEGORY_LABELS = {
  info: 'Inspect',
  raster: 'Convert & reproject rasters',
  mosaic: 'Mosaics, VRTs & overviews',
  terrain: 'Terrain & elevation',
  analysis: 'Raster analysis',
  tiles: 'Tiles & indexes',
  vector: 'Vector data',
  projection: 'Coordinates & projections',
};
export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);

export const MODERN_GROUP_LABELS = {
  dataset: 'Any dataset',
  raster: 'Raster',
  vector: 'Vector',
  mdim: 'Multidimensional',
  driver: 'Driver utilities',
  vsi: 'Virtual file systems',
};

export const store = {
  classic: [],
  modern: [],
  drivers: [],
  driverByName: new Map(),
  gdalVersion: '',
  recipes: [],
};

export async function loadAll() {
  const [index, modern, drivers, notes, recipes] = await Promise.all([
    getJSON('classic/_index.json'),
    getJSON('modern.json'),
    getJSON('drivers.json'),
    getJSON('notes.json').catch(() => ({ args: {}, commands: {} })),
    getJSON('recipes.json').catch(() => ({ recipes: [] })),
  ]);
  const classicRaw = await Promise.all(
    index.order.map((id) => getJSON(`classic/${encodeURIComponent(id.replace(/\.py$/, ''))}.json`).catch((e) => {
      console.warn(e);
      return null;
    })),
  );
  store.classic = classicRaw.filter(Boolean).map(normaliseClassic);
  store.modern = modern.commands.filter((c) => !c.pipeline).map((c) => normaliseModern(c, notes));
  store.drivers = drivers.drivers;
  store.driverByName = new Map(drivers.drivers.map((d) => [d.name.toLowerCase(), d]));
  store.gdalVersion = modern.gdal;
  store.recipes = recipes.recipes;
  return store;
}

export function findTool(catalog, id) {
  const list = catalog === 'modern' ? store.modern : store.classic;
  return list.find((t) => t.id === id) || (catalog === 'modern' ? list.find((t) => t.id.startsWith(`${id} `)) : null) || null;
}

/* ---------- classic ---------- */

function normaliseArg(a) {
  return {
    name: a.name,
    label: a.label || humanize(a.name),
    type: a.type || 'string',
    choices: a.choices,
    choiceHelp: a.choiceHelp,
    scope: a.scope,
    source: a.source,
    optional: !!a.optional,
    placeholder: a.placeholder,
    min: a.min,
    max: a.max,
    step: a.step,
    integer: !!a.integer,
  };
}

function normaliseClassic(t) {
  const positionals = (t.positionals || []).map((p) => ({
    key: `pos:${p.name}`,
    flag: null,
    aliases: [],
    label: p.label || humanize(p.name),
    help: p.help || '',
    tip: p.tip,
    essential: true,
    repeat: !!p.repeat,
    required: !!p.required,
    positional: true,
    kind: p.kind || 'input',
    leading: p.kind === 'enum',
    modes: p.modes,
    args: [
      normaliseArg({
        name: p.name,
        label: p.label,
        type: p.kind === 'enum' || p.choices ? 'enum' : p.type || (p.kind === 'value' ? 'string' : 'file'),
        choices: p.choices,
        choiceHelp: p.choiceHelp,
        placeholder: p.placeholder,
      }),
    ],
  }));
  const seen = new Map();
  const uniqueKey = (flag) => {
    const n = (seen.get(flag) || 0) + 1;
    seen.set(flag, n);
    return n === 1 ? flag : `${flag}#${n}`;
  };
  const groups = (t.groups || []).map((g) => ({
    title: g.title,
    fields: g.options.map((o) => ({
      key: uniqueKey(o.flag),
      flag: o.flag,
      aliases: o.aliases || [],
      label: o.label || o.flag,
      help: o.help || '',
      tip: o.tip,
      essential: !!o.essential,
      repeat: !!o.repeat,
      required: !!o.required,
      positional: false,
      args: (o.args || []).map(normaliseArg),
      joiner: o.joiner,
      modes: o.modes,
      conflicts: o.conflicts || [],
      defaultValue: o.default,
      example: o.example,
    })),
  }));
  const hasConfig = groups.some((g) => g.fields.some((f) => f.flag === '--config'));
  if (!hasConfig) {
    groups.push({
      title: 'General',
      fields: [
        {
          key: '--config',
          flag: '--config',
          aliases: [],
          label: 'Configuration option',
          help: 'Sets a GDAL configuration option for this run only, as KEY=VALUE. Used to tune caching, networking and driver behaviour.',
          tip: 'GDAL_CACHEMAX=1024 gives GDAL 1 GB of block cache. GDAL_NUM_THREADS=ALL_CPUS lets compression use every core. Older GDAL (before 3.8) writes this as --config KEY VALUE.',
          essential: false,
          repeat: true,
          required: false,
          positional: false,
          args: [normaliseArg({ name: 'option', label: 'KEY=VALUE', type: 'kv', source: 'config' })],
          conflicts: [],
        },
      ],
    });
  }
  return finish({
    id: t.id,
    catalog: 'classic',
    program: [t.id],
    title: t.title || t.id,
    summary: t.summary || '',
    about: t.about || '',
    docs: t.docs,
    counterpart: t.modern || null,
    category: t.category || 'raster',
    python: !!t.python,
    since: t.since,
    examples: t.examples || [],
    positionals,
    groups,
  });
}

/* ---------- modern ---------- */

const GROUP_TITLES = {
  Base: 'Options',
  Advanced: 'Advanced',
  'Advanced Resampling': 'Advanced resampling',
  Common: 'General',
  Esoteric: 'Rarely needed',
  Publication: 'Publishing',
};

function modernArgType(a) {
  const n = a.name;
  if (a.choices) return 'enum';
  if (/(^|-)format$/.test(n) || n === 'output-format' || n === 'input-format') return 'driver';
  if (/(^|-)crs$/.test(n) || n === 'srs' || n === 'dst-crs' || n === 'src-crs') return 'crs';
  if (n === 'creation-option' || n === 'co') return 'kv';
  if (n === 'layer-creation-option') return 'kv';
  if (n === 'open-option' || n === 'output-open-option') return 'kv';
  if (n === 'config') return 'kv';
  if (n === 'sql') return 'sql';
  if (n === 'where') return 'expr';
  if (a.type.startsWith('dataset')) return 'file';
  if (a.type.startsWith('integer') || a.type.startsWith('real')) return 'number';
  return 'string';
}

function kvSource(name) {
  if (name === 'creation-option') return 'creation';
  if (name === 'layer-creation-option') return 'layer-creation';
  if (name.endsWith('open-option')) return 'open';
  if (name === 'config') return 'config';
  return null;
}

function driverScope(a) {
  const caps = a.driverCaps || [];
  if (caps.includes('DCAP_RASTER') && !caps.includes('DCAP_VECTOR')) return 'raster';
  if (caps.includes('DCAP_VECTOR') && !caps.includes('DCAP_RASTER')) return 'vector';
  return null;
}

function metavarNames(metavar, count) {
  if (metavar && metavar.includes(',')) {
    const parts = metavar.split(',').map((s) => s.replace(/[<>]/g, '').trim());
    if (parts.length === count) return parts;
  }
  return Array.from({ length: count }, (_, i) => `value ${i + 1}`);
}

function normaliseModern(c, notes) {
  const cmdNotes = notes.commands?.[c.id] || {};
  const essentials = new Set(cmdNotes.essential || []);
  const hasEssentials = essentials.size > 0;
  const positionals = [];
  const grouped = new Map();
  const mutexMembers = new Map();
  for (const a of c.args) if (a.mutex) mutexMembers.set(a.mutex, [...(mutexMembers.get(a.mutex) || []), `--${a.name}`]);

  for (const a of c.args) {
    const generic = notes.args?.[a.name] || {};
    const specific = cmdNotes.args?.[a.name] || {};
    const isList = a.type.endsWith('_list');
    const fixed = isList && a.minCount > 1 && a.minCount === a.maxCount;
    const type = modernArgType(a);
    const baseArg = {
      name: a.name,
      label: specific.label || generic.label || humanize(a.name),
      type,
      choices: a.choices,
      choiceHelp: specific.choiceHelp || generic.choiceHelp,
      scope: type === 'driver' ? driverScope(a) : undefined,
      source: type === 'kv' ? kvSource(a.name) : undefined,
      placeholder: a.default !== undefined ? String(a.default) : a.metavar && !a.metavar.includes(',') ? a.metavar.replace(/[<>]/g, '') : '',
      min: a.min,
      max: a.max,
      integer: a.type.startsWith('integer'),
    };
    let args;
    if (a.type === 'boolean') args = [];
    else if (fixed) {
      args = metavarNames(a.metavar, a.minCount).map((n) => ({ ...baseArg, name: n, label: humanize(n), placeholder: '' }));
    } else args = [baseArg];

    const field = {
      key: a.positional !== undefined ? `pos:${a.name}` : `--${a.name}`,
      flag: `--${a.name}`,
      aliases: a.aliases || [],
      label: specific.label || generic.label || humanize(a.name),
      help: specific.help || generic.help || sentence(a.desc),
      gdalDesc: sentence(a.desc),
      tip: specific.tip || generic.tip,
      essential: hasEssentials ? essentials.has(a.name) : !a.cat,
      repeat: isList && !fixed && (a.repeat || a.packed) && !(a.maxCount === 1),
      pack: fixed || (isList && !a.repeat && a.packed) ? ',' : null,
      required: !!a.required,
      positional: a.positional !== undefined,
      positionalIndex: a.positional,
      kind: a.type.startsWith('dataset') ? (/^output/.test(a.name) ? 'output' : 'input') : 'value',
      args,
      conflicts: a.mutex ? mutexMembers.get(a.mutex).filter((f) => f !== `--${a.name}`) : [],
      defaultValue: a.default,
    };
    if (field.positional) {
      positionals.push(field);
      continue;
    }
    const title = GROUP_TITLES[a.cat || 'Base'] || a.cat;
    if (!grouped.has(title)) grouped.set(title, []);
    grouped.get(title).push(field);
  }
  positionals.sort((x, y) => x.positionalIndex - y.positionalIndex);
  const order = ['Options', 'Advanced', 'Advanced resampling', 'Publishing', 'Rarely needed', 'General'];
  const groups = [...grouped.entries()]
    .sort((x, y) => order.indexOf(x[0]) - order.indexOf(y[0]))
    .map(([title, fields]) => ({ title, fields }));

  return finish({
    id: c.id,
    catalog: 'modern',
    program: c.path,
    title: cmdNotes.title || sentence(c.desc).replace(/\.$/, ''),
    summary: sentence(c.desc),
    about: cmdNotes.about || '',
    docs: c.docs,
    counterpart: cmdNotes.classic || null,
    examples: cmdNotes.examples || [],
    category: c.group,
    usage: c.usage,
    positionals,
    groups,
  });
}

function finish(tool) {
  tool.fieldsByKey = new Map();
  tool.flagIndex = new Map();
  tool.flagAlternates = new Map(); // flag -> fields, when one flag means different things per mode
  for (const f of [...tool.positionals, ...tool.groups.flatMap((g) => g.fields)]) {
    tool.fieldsByKey.set(f.key, f);
    if (f.flag && !f.positional) {
      if (tool.flagIndex.has(f.flag)) {
        tool.flagAlternates.set(f.flag, [...(tool.flagAlternates.get(f.flag) || [tool.flagIndex.get(f.flag)]), f]);
      }
      if (!tool.flagIndex.has(f.flag)) tool.flagIndex.set(f.flag, f);
      for (const al of f.aliases) if (!tool.flagIndex.has(al)) tool.flagIndex.set(al, f);
    }
    if (f.positional && f.flag && tool.catalog === 'modern') {
      // modern positionals may also be written as --input x / -i x
      tool.flagIndex.set(f.flag, f);
      for (const al of f.aliases) if (!tool.flagIndex.has(al)) tool.flagIndex.set(al, f);
    }
  }
  tool.search = [tool.id, tool.title, tool.summary, tool.counterpart || ''].join(' ').toLowerCase();
  return tool;
}

/* ---------- helpers ---------- */

export function humanize(name) {
  const s = String(name).replace(/^-+/, '').replace(/[-_]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function sentence(s) {
  if (!s) return '';
  s = s.trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?)]$/.test(s) ? s : `${s}.`;
}

/** Guess the output driver from a filename's extension. */
export function driverForPath(path, scope) {
  const m = /\.([a-z0-9.]+)$/i.exec(path || '');
  if (!m) return null;
  const ext = m[1].toLowerCase();
  const preferred = { tif: 'GTiff', tiff: 'GTiff', gpkg: 'GPKG', shp: 'ESRI Shapefile', geojson: 'GeoJSON', json: 'GeoJSON', vrt: 'VRT', csv: 'CSV', kml: 'KML', fgb: 'FlatGeobuf', parquet: 'Parquet', png: 'PNG', jpg: 'JPEG', jpeg: 'JPEG', nc: 'netCDF', gml: 'GML', gpx: 'GPX', dxf: 'DXF', mbtiles: 'MBTiles', pmtiles: 'PMTiles', webp: 'WEBP', img: 'HFA', asc: 'AAIGrid', jp2: 'JP2OpenJPEG', xyz: 'XYZ' };
  if (preferred[ext]) return store.driverByName.get(preferred[ext].toLowerCase()) || null;
  return store.drivers.find((d) => (d.ext || []).includes(ext) && (!scope || d.scopes.includes(scope))) || null;
}
