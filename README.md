# GDAL Command Studio

**Build GDAL commands you can read.** Pick a tool, fill in a form, and watch the command write itself, with every flag explained in plain English.

Live at **[capitalcoders.ca/gdal](https://capitalcoders.ca/gdal/)**.

[GDAL](https://gdal.org) is the engine underneath almost every piece of GIS software, but its command-line tools have thousands of options and a steep learning curve. This is a free, open-source visual builder for them:

- **476 tested examples.** Every tool has worked examples, each one run against real GDAL before it went in.
- **Every common tool, explained.** 32 classic utilities (`gdal_translate`, `gdalwarp`, `ogr2ogr`, `gdaldem`, `gdal_calc.py` …), option by option, written for people who have never used GDAL.
- **The whole new `gdal` CLI.** All 116 commands from GDAL 3.11+ (`gdal raster reproject`, `gdal vector clip` …), generated from GDAL's own machine-readable usage, so nothing is missing or out of date.
- **Smart pickers.** Search 200+ coordinate systems by name or EPSG code, choose from 213 formats, and get the real creation, layer and open options for the format you're writing (worked out from your output file's extension).
- **Read any command.** Paste a command you found online and it opens in the form with each part explained.
- **Shareable.** The URL is the command, so a link opens the form filled in.
- **bash, PowerShell or Windows cmd.** Quoting and line continuations are correct for each shell.
- **Private by design.** Static HTML and JavaScript. Nothing is uploaded, and nothing runs on a server.

## Run it locally

No dependencies. Build the site, then serve the `site/` folder with any static web server:

```sh
node scripts/build_pages.mjs        # writes site/
cd site && python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy

`node scripts/build_pages.mjs` writes `site/`: every page as real HTML (one per tool, how-to guide and index), plus the assets, data, `sitemap.xml`, `404.html` and an Apache `.htaccess`. Upload the **contents** of `site/` to the folder the site is served from. `site/` is committed, so a fresh clone is ready to upload; rebuild and commit it whenever `data/` or `assets/` change.

The build assumes https://capitalcoders.ca/gdal/. For another address, set `SITE_URL`:

```sh
SITE_URL=https://example.org/gdal/ node scripts/build_pages.mjs
```

If the path isn't `/gdal/`, also change the `ErrorDocument` line in `.htaccess`.

### Search engines

Each tool and guide has its own URL (`/gdal/gdalwarp/`, `/gdal/gdal-raster-reproject/`, `/gdal/how-to/clip-a-raster-to-a-polygon/`). Its content is in the HTML, with its own title, description, canonical link and schema.org data. Submit `sitemap.xml` in Google Search Console, and add `Sitemap: https://capitalcoders.ca/gdal/sitemap.xml` to the domain's root `robots.txt`. Old `#/tool/…` links redirect to the new pages.

## How it's put together

```
scripts/build_pages.mjs  builds site/: one real HTML page per tool, guide and index + sitemap
assets/style.css      all styling (light + dark)
assets/js/data.js     loads the catalogs, normalises classic + modern tools into one model
assets/js/command.js  form state → tokens → shell text, and the command parser
assets/js/pickers.js  searchable pickers for CRS, formats and KEY=VALUE options
assets/js/app.js      routing, the form, the command panel
assets/js/views.js    HTML shared by the app and the page builder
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
node scripts/build_pages.mjs
```

## Contributing

The most useful contributions are better explanations. See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/catalog-schema.md](docs/catalog-schema.md).

## Licence

MIT. See [LICENSE](LICENSE).

GDAL Command Studio is an independent project. It isn't affiliated with or endorsed by the GDAL project or OSGeo. GDAL is © its contributors, under the MIT licence.
