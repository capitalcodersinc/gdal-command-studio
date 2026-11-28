// Turns form state into command tokens, renders them for a shell, and parses commands back.
//
// state = { values: { [fieldKey]: string[][] }, extra: string }
//   each entry is a list of occurrences; each occurrence is the list of that field's arg values.
//   An on/off switch that is on is stored as [[]].

import { store } from './data.js';

export const SHELLS = {
  bash: { label: 'bash / zsh', cont: ' \\' },
  powershell: { label: 'PowerShell', cont: ' `' },
  cmd: { label: 'Windows cmd', cont: ' ^' },
};

export function emptyState() {
  return { values: {}, extra: '' };
}

/** Is a field currently hidden by a mode choice (gdaldem hillshade vs slope …)? */
export function fieldHidden(tool, field, state) {
  if (!field.modes) return false;
  const modeField = tool.positionals.find((p) => p.leading);
  const mode = modeField && state.values[modeField.key]?.[0]?.[0];
  return !!mode && !field.modes.includes(mode);
}

function occurrenceFilled(field, occ) {
  if (!field.args.length) return true;
  if (field.args.every((a) => a.optional)) return true; // e.g. -scale with no values
  return field.args.some((a, i) => !a.optional && (occ[i] ?? '') !== '') || (occ.some((v) => v !== '') && field.args.every((a) => a.optional));
}

function trimOccurrence(field, occ) {
  // drop trailing empty optional args
  let n = field.args.length;
  while (n > 0 && field.args[n - 1].optional && (occ[n - 1] ?? '') === '') n--;
  return occ.slice(0, n).map((v) => v ?? '');
}

/**
 * Build token list. Each token: { text, role, key }
 * roles: program, mode, flag, value, input, output, extra
 */
export function buildTokens(tool, state) {
  const tokens = tool.program.map((p) => ({ text: p, role: 'program' }));
  const vals = state.values;

  for (const f of tool.positionals.filter((p) => p.leading)) {
    for (const occ of vals[f.key] || []) if (occ[0]) tokens.push({ text: occ[0], role: 'mode', key: f.key });
  }

  for (const g of tool.groups) {
    for (const f of g.fields) {
      if (fieldHidden(tool, f, state)) continue;
      const occs = (vals[f.key] || []).filter((o) => occurrenceFilled(f, o));
      if (!occs.length) continue;
      if (f.pack && f.args.length === 1) {
        // a list written once, comma-separated
        tokens.push({ text: f.flag, role: 'flag', key: f.key });
        tokens.push({ text: occs.map((o) => o[0]).join(f.pack), role: 'value', key: f.key });
        continue;
      }
      for (const occ of occs) {
        const values = trimOccurrence(f, occ);
        if (f.joiner && values.length) {
          tokens.push({ text: `${f.flag}${f.joiner}${values.join(' ')}`, role: 'flag', key: f.key });
        } else if (f.pack) {
          tokens.push({ text: f.flag, role: 'flag', key: f.key });
          tokens.push({ text: values.join(f.pack), role: 'value', key: f.key });
        } else {
          tokens.push({ text: f.flag, role: 'flag', key: f.key });
          for (const v of values) tokens.push({ text: v, role: 'value', key: f.key });
        }
      }
    }
  }

  if (state.extra && state.extra.trim()) {
    for (const t of tokenize(state.extra)) tokens.push({ text: t, role: 'extra', key: 'extra' });
  }

  for (const f of tool.positionals.filter((p) => !p.leading)) {
    if (fieldHidden(tool, f, state)) continue;
    for (const occ of vals[f.key] || []) {
      if ((occ[0] ?? '') === '') continue;
      // the new gdal CLI reads a bare "-80.9,43.3" as an option, so negative values use --name=value
      const text = tool.catalog === 'modern' && occ[0].startsWith('-') && f.flag ? `${f.flag}=${occ[0]}` : occ[0];
      tokens.push({ text, role: f.kind === 'output' ? 'output' : f.kind === 'value' ? 'value' : 'input', key: f.key });
    }
  }
  return tokens;
}

/* ---------- quoting ---------- */

const SAFE = {
  bash: /^[A-Za-z0-9_\-.,:/=+@%^]+$/,
  powershell: /^[A-Za-z0-9_\-.:/\\=+%]+$/,
  cmd: /^[A-Za-z0-9_\-.,:/\\=+@]+$/,
};

// File names may keep * and ? unquoted so the shell expands them (tiles/*.tif).
// Everywhere else a wildcard is quoted so GDAL receives it as typed (-filename_filter '*.tif').
const GLOB_OK = /^[A-Za-z0-9_\-.,:/=+@%^*?]+$/;

export function quote(text, shell = 'bash', allowGlob = false) {
  if (text === '') return shell === 'bash' ? "''" : '""';
  if (SAFE[shell].test(text)) return text;
  if (allowGlob && shell === 'bash' && GLOB_OK.test(text)) return text;
  if (shell === 'bash') {
    // "zoning = 'R1'" reads better than 'zoning = '\''R1'\''' when nothing in it is special inside double quotes
    if (text.includes("'") && !/[$`"\\!]/.test(text)) return `"${text}"`;
    return `'${text.replace(/'/g, `'\\''`)}'`;
  }
  if (shell === 'powershell' && text.includes("'") && !/[$`"]/.test(text)) return `"${text}"`;
  if (shell === 'powershell') return `'${text.replace(/'/g, "''")}'`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function quoteToken(t, shell = 'bash') {
  return quote(t.text, shell, t.role === 'input' || t.role === 'output');
}

/**
 * Lay tokens out into lines: program (+mode) on the first line, then one option per line,
 * then the positionals together on the last line.
 */
export function layoutLines(tokens) {
  const lines = [];
  let cur = [];
  let lastKey = null;
  for (const t of tokens) {
    const startsNew =
      (t.role === 'flag' && (cur.length > 0)) ||
      ((t.role === 'input' || t.role === 'output') && lastKey !== 'pos' && cur.length > 0) ||
      (t.role === 'extra' && lastKey !== 'extra' && cur.length > 0);
    const isProgramLine = lines.length === 0 && cur.every((c) => c.role === 'program' || c.role === 'mode');
    if (startsNew && !(isProgramLine && (t.role === 'mode'))) {
      lines.push(cur);
      cur = [];
    }
    cur.push(t);
    lastKey = t.role === 'input' || t.role === 'output' ? 'pos' : t.role === 'extra' ? 'extra' : t.key;
  }
  if (cur.length) lines.push(cur);
  return lines;
}

export function renderText(tokens, shell = 'bash', multiline = false) {
  const q = (t) => quoteToken(t, shell);
  if (!multiline) return tokens.map(q).join(' ');
  const lines = layoutLines(tokens);
  return lines.map((l, i) => (i ? '  ' : '') + l.map(q).join(' ') + (i < lines.length - 1 ? SHELLS[shell].cont : '')).join('\n');
}

/* ---------- parsing ---------- */

/** Split a shell command line into words. Understands '…', "…", backslash escapes and line continuations. */
export function tokenize(src) {
  const s = src.replace(/\s*(\\|`|\^)\r?\n/g, ' ').replace(/\r?\n/g, ' ');
  const out = [];
  let cur = '';
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      const end = j === -1 ? s.length : j;
      cur += s.slice(i + 1, end);
      // PowerShell '' escape inside single quotes
      i = end;
      while (s[i + 1] === "'" && s[i + 2] !== undefined && s[i + 2] !== ' ') {
        const k = s.indexOf("'", i + 2);
        if (k === -1) break;
        cur += "'" + s.slice(i + 2, k);
        i = k;
      }
      inWord = true;
    } else if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && (s[i + 1] === '"' || s[i + 1] === '\\' || s[i + 1] === '$')) i++;
        cur += s[i++];
      }
      inWord = true;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i];
      inWord = true;
    } else if (/\s/.test(c)) {
      if (inWord) out.push(cur);
      cur = '';
      inWord = false;
    } else {
      cur += c;
      inWord = true;
    }
  }
  if (inWord) out.push(cur);
  return out;
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const looksLikeFlag = (t) => /^-{1,2}[A-Za-z]/.test(t) && !NUMBER.test(t);

/** Work out which tool a command line is for. Returns { tool, rest } or null. */
export function identify(words) {
  if (!words.length) return null;
  let i = 0;
  // skip env assignments and "python" launcher
  while (i < words.length && /^[A-Z_][A-Z0-9_]*=/.test(words[i])) i++;
  if (/^python[0-9.]*(\.exe)?$/i.test(base(words[i] || ''))) i++;
  const prog = base(words[i] || '').replace(/\.exe$/i, '');
  if (prog === 'gdal') {
    let best = null;
    for (const t of store.modern) {
      const p = t.program;
      if (p.every((w, k) => (k === 0 ? true : words[i + k] === w)) && (!best || p.length > best.program.length)) best = t;
    }
    if (best) return { tool: best, rest: words.slice(i + best.program.length) };
    return null;
  }
  const tool =
    store.classic.find((t) => t.id === prog) ||
    store.classic.find((t) => t.id.replace(/\.py$/, '') === prog.replace(/\.py$/, ''));
  return tool ? { tool, rest: words.slice(i + 1) } : null;
}

function base(p) {
  return p.split(/[\\/]/).pop();
}

/** Parse a full command line. Returns { tool, state, unknown[] } or { error }. */
export function parseCommand(text) {
  const words = tokenize(text.trim());
  if (!words.length) return { error: 'Paste a command to read it.' };
  const found = identify(words);
  if (!found) {
    return { error: `“${base(words[0])}” isn't a GDAL program this app knows yet.` };
  }
  const { tool, rest } = found;
  const state = emptyState();
  const unknown = [];
  const extra = [];
  const loose = [];
  const modeField = tool.positionals.find((p) => p.leading);
  const mode = modeField ? rest.find((w) => modeField.args[0].choices?.includes(w)) : null;
  const lookup = (flag) => {
    const alts = tool.flagAlternates.get(flag);
    if (alts && mode) return alts.find((f) => !f.modes || f.modes.includes(mode)) || alts[0];
    return tool.flagIndex.get(flag);
  };

  for (let i = 0; i < rest.length; i++) {
    let w = rest[i];
    let inline = null;
    if (w.startsWith('--') && w.includes('=')) {
      const k = w.indexOf('=');
      inline = w.slice(k + 1);
      w = w.slice(0, k);
    }
    // known flags first, so digit flags like -3d and -8 work; unknown dash-words that look numeric are values
    let field = w.startsWith('-') ? lookup(w) || matchJoined(tool, rest[i]) : null;
    if (field && field.joiner && rest[i].startsWith(field.flag + field.joiner)) {
      inline = rest[i].slice(field.flag.length + field.joiner.length);
    }
    if (!field) {
      if (looksLikeFlag(w)) {
        unknown.push(rest[i]);
        extra.push(rest[i]);
        // --debug ON / --config KEY VALUE (old style) take values we can recognise
        if (/^--debug$/i.test(w) && /^(on|off)$/i.test(rest[i + 1] || '')) extra.push(rest[++i]);
      } else loose.push(rest[i]);
      continue;
    }
    if (field.positional) {
      // modern: --input foo
      const v = inline ?? rest[++i] ?? '';
      push(state, field, [v]);
      continue;
    }
    if (!field.args.length) {
      push(state, field, []);
      continue;
    }
    if (inline !== null) {
      addValues(state, field, field.pack ? inline.split(field.pack) : [inline]);
      continue;
    }
    if (field.pack) {
      const v = rest[++i] ?? '';
      addValues(state, field, field.args.length > 1 || !field.repeat ? v.split(field.pack) : [v]);
      continue;
    }
    const vals = [];
    for (let k = 0; k < field.args.length; k++) {
      const next = rest[i + 1];
      if (next === undefined) break;
      if (field.args[k].optional && (looksLikeFlag(next) || tool.flagIndex.has(next))) break;
      if (field.args[k].optional && field.args[k].type === 'number' && !NUMBER.test(next)) break;
      vals.push(next);
      i++;
    }
    // old-style --config KEY VALUE
    if (field.flag === '--config' && vals.length === 1 && !vals[0].includes('=') && rest[i + 1] !== undefined) {
      vals[0] = `${vals[0]}=${rest[++i]}`;
    }
    push(state, field, vals);
  }

  // positionals: leading enum (mode) first, then fill in order
  const pos = tool.positionals;
  const lead = pos.filter((p) => p.leading);
  for (const p of lead) {
    const idx = loose.findIndex((w) => p.args[0].choices?.includes(w));
    if (idx !== -1) push(state, p, [loose.splice(idx, 1)[0]]);
    else if (loose.length) push(state, p, [loose.shift()]);
  }
  const ordered = pos.filter((p) => !p.leading && !(state.values[p.key]?.length) && !fieldHidden(tool, p, state));
  for (let k = 0; k < ordered.length && loose.length; k++) {
    const p = ordered[k];
    if (p.repeat) {
      const needAfter = ordered.slice(k + 1).filter((q) => q.required).length;
      const take = Math.max(1, loose.length - needAfter);
      for (const w of loose.splice(0, take)) push(state, p, [w]);
    } else {
      push(state, p, [loose.shift()]);
    }
  }
  extra.push(...loose);
  state.extra = extra.map((t) => quote(t)).join(' ');
  return { tool, state, unknown, leftover: loose };
}

function matchJoined(tool, word) {
  for (const f of tool.flagIndex.values()) if (f.joiner && word.startsWith(f.flag + f.joiner)) return f;
  return null;
}

function push(state, field, occ) {
  (state.values[field.key] ||= []).push(occ);
}

function addValues(state, field, values) {
  if (field.args.length > 1) push(state, field, values);
  else for (const v of values) push(state, field, [v]);
}

/** Plain-language list describing each part of the command, in order. */
export function explain(tool, tokens) {
  const rows = [];
  let i = 0;
  const prog = tokens.filter((t) => t.role === 'program');
  rows.push({ key: null, role: 'program', text: prog.map((t) => t.text).join(' '), label: tool.title, help: tool.summary });
  i = prog.length;
  while (i < tokens.length) {
    const t = tokens[i];
    const group = [t];
    // collect the tokens that belong to this occurrence
    if (t.role === 'flag') {
      while (tokens[i + 1] && tokens[i + 1].role === 'value' && tokens[i + 1].key === t.key) group.push(tokens[++i]);
    }
    i++;
    const field = tool.fieldsByKey.get(t.key);
    if (t.role === 'extra') {
      rows.push({ key: 'extra', role: 'extra', text: group.map((g) => g.text).join(' '), label: 'Extra argument', help: 'Passed through as typed. This app doesn’t describe it.' });
      continue;
    }
    if (!field) continue;
    let help = field.help;
    if (t.role === 'mode' && field.args[0].choiceHelp?.[t.text]) help = field.args[0].choiceHelp[t.text];
    const choiceNotes = group
      .slice(1)
      .map((g, k) => field.args[Math.min(k, field.args.length - 1)]?.choiceHelp?.[g.text])
      .filter(Boolean);
    rows.push({
      key: t.key,
      role: t.role,
      text: group.map((g) => g.text).join(' '),
      label: field.label,
      help,
      note: choiceNotes.join(' '),
    });
  }
  return rows;
}
