# Catalog schema

GDAL Command Studio has two catalogs:

| Catalog | Source | Files |
|---|---|---|
| **Modern** (`gdal raster reproject …`) | Generated from `gdal --json-usage` and `--help` by `scripts/build_catalog.py`. Don't edit by hand. | `data/modern.json`, `data/drivers.json` |
| **Classic** (`gdal_translate`, `gdalwarp`, `ogr2ogr` …) | Hand-written, one file per utility. Contributions welcome. | `data/classic/<tool>.json`, listed in `data/classic/_index.json` |

Plain-English notes and recipes for both live in `data/recipes.json` and `data/notes.json`.

## Classic tool file — `data/classic/<id>.json`

```jsonc
{
  "id": "gdal_translate",                // program name exactly as typed
  "title": "Convert & subset rasters",    // short task-oriented name, sentence case
  "category": "raster",                   // raster | vector | terrain | mosaic | analysis | info | projection | tiles
  "summary": "Converts a raster between formats, and can subset, resample and rescale it on the way.",
  "about": "One or two short paragraphs in plain English: what it is for, when to reach for it, and when another tool fits better.",
  "docs": "https://gdal.org/programs/gdal_translate.html",
  "modern": "gdal raster convert",        // closest modern `gdal` command, or null
  "since": null,                          // GDAL version that added the tool, if recent (e.g. "3.8")
  "python": false,                        // true for the .py scripts (gdal_calc.py etc.)

  // Positional arguments in the order they are written AFTER all options.
  "positionals": [
    { "name": "src", "label": "Input raster", "kind": "input",  "required": true,  "repeat": false,
      "placeholder": "input.tif", "help": "Any raster GDAL can read: a file, a URL with /vsicurl/, a subdataset name…" },
    { "name": "dst", "label": "Output file",  "kind": "output", "required": true,  "repeat": false,
      "placeholder": "output.tif", "help": "…" }
  ],

  // Options, grouped into sections shown as separate panels. First group is open by default.
  "groups": [
    {
      "title": "Output format",
      "options": [
        {
          "flag": "-of",                  // exactly as typed, including leading dash(es)
          "aliases": [],                  // other spellings accepted by GDAL (e.g. "-f" for ogr2ogr "-f")
          "label": "Output format",       // human label, sentence case
          "help": "Which driver writes the output. Defaults to GTiff.",
          "tip": null,                    // optional extra advice ("Use COG for web serving")
          "essential": true,              // shown without expanding "more options"
          "repeat": false,                // true when the flag may be given several times (-b 1 -b 2, -co A=B -co C=D)
          "args": [                       // [] for a plain on/off switch
            { "name": "format", "type": "driver", "scope": "raster" }
          ],
          "default": "GTiff",             // documentation only; never emitted
          "conflicts": [],                // flags that cannot be combined with this one
          "example": "-of COG"
        }
      ]
    }
  ]
}
```

### Argument types (`args[].type`)

| type | UI | Notes |
|---|---|---|
| `string` | text box | |
| `number` | numeric box | add `"min"`, `"max"`, `"step"`, `"integer": true` as useful |
| `enum` | select | requires `"choices": ["near","bilinear", …]`; optional `"choiceHelp": {"near": "…"}` |
| `crs` | CRS picker (EPSG search + free text) | |
| `driver` | format picker | `"scope": "raster" \| "vector"` |
| `kv` | `KEY=VALUE` editor | `"source": "creation" \| "layer-creation" \| "open" \| "config"` lets the UI suggest driver options |
| `file` | text box styled as a path | |
| `sql` | multi-line text box | |
| `expr` | single-line text box styled as code | e.g. `gdal_calc --calc` |
| `bands` | band number | |

Every arg can have `"optional": true` (only trailing args), `"label"` and `"placeholder"`.
A flag whose values are written as one token joined by `=` (e.g. `--calc="A+B"` style) uses `"joiner": "="` on the option.

### Rules of thumb for writers

- Check every flag against the utility's `--help` output for the GDAL version you have, and against gdal.org.
- Write `help` for someone who has never used GDAL. Say what changes in the output, not how GDAL implements it.
- Mark at most 6–8 options per tool `"essential": true`: the ones most people need.
- Leave out options that only exist for debugging (`--debug`, `--help-general`) — the app adds the general options itself.

## `_index.json`

```json
{ "order": ["gdalinfo", "gdal_translate", "…"] }
```
