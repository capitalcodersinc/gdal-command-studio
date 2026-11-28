# GDAL Command Studio

**Build GDAL commands you can read.** Pick a tool, fill in a form, and watch the command write itself, with every flag explained in plain English.

Live at **[capitalcoders.ca/gdal](https://capitalcoders.ca/gdal/)**.

[GDAL](https://gdal.org) is the engine underneath almost every piece of GIS software, but its command-line tools have thousands of options and a steep learning curve. This is a free, open-source visual builder for them:

- **Every common tool, explained.** 32 classic utilities (`gdal_translate`, `gdalwarp`, `ogr2ogr`, `gdaldem`, `gdal_calc.py` …), option by option, written for people who have never used GDAL.
- **The whole new `gdal` CLI.** All 116 commands from GDAL 3.11+ (`gdal raster reproject`, `gdal vector clip` …), generated from GDAL's own machine-readable usage, so nothing is missing or out of date.
- **Smart pickers.** Search 200+ coordinate systems by name or EPSG code, choose from 213 formats, and get the real creation, layer and open options for the format you're writing (worked out from your output file's extension).
- **Read any command.** Paste a command you found online and it opens in the form with each part explained.
- **Shareable.** The URL is the command, so a link opens the form filled in.
- **bash, PowerShell or Windows cmd.** Quoting and line continuations are correct for each shell.
- **Private by design.** Static HTML and JavaScript. Nothing is uploaded, and nothing runs on a server.

## Run it locally

No build step. Serve the folder with any static web server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk won't work, because browsers block `fetch()` on `file://`.)

## Deploy

Copy the folder to any static host: cPanel/Apache, GitHub Pages, Netlify, S3. The included `.htaccess` turns on compression and caching, and stops Apache running anything in the data folders. `scripts/`, `tests/` and `docs/` aren't needed on the server.

## How it's put together

```
index.html            page shell
assets/style.css      all styling (light + dark)
assets/js/data.js     loads the catalogs, normalises classic + modern tools into one model
assets/js/command.js  form state → tokens → shell text, and the command parser
assets/js/pickers.js  searchable pickers for CRS, formats and KEY=VALUE options
assets/js/app.js      routing, the form, the command panel
data/classic/*.json   hand-written catalog, one file per classic tool
data/notes.json       plain-English help for the modern CLI
data/recipes.json     the "common jobs" on the home page (plain command strings)
data/modern.json      generated: every `gdal` subcommand and argument
data/drivers.json     generated: every format with its creation/layer/open options
data/crs.json         generated: coordinate systems, names from the PROJ database
scripts/build_catalog.py  regenerates the three generated files from your local GDAL
tests/run.mjs         checks every recipe parses and round-trips, and links resolve
```

### Updating for a new GDAL release

```sh
python3 scripts/build_catalog.py   # needs GDAL 3.11+ and PROJ on PATH
node tests/run.mjs
```

## Contributing

The most useful contributions are better explanations. See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/catalog-schema.md](docs/catalog-schema.md).

## Licence

MIT. See [LICENSE](LICENSE).

GDAL Command Studio is an independent project. It isn't affiliated with or endorsed by the GDAL project or OSGeo. GDAL is © its contributors, under the MIT licence.
