# Contributing

Thanks for helping make GDAL easier to learn.

## Improve an explanation

Most of the value here is in the words. If an option's help is unclear, wrong or missing a useful tip:

- **Classic tools:** edit `data/classic/<tool>.json` (Python scripts drop the `.py`, so `gdal_calc.py` is `gdal_calc.json`). The format is described in [docs/catalog-schema.md](docs/catalog-schema.md).
- **New `gdal` CLI:** edit `data/notes.json`. Don't edit `data/modern.json`; it is generated.

Writing guidelines:

- Write for someone who has never used GDAL. Say what changes in the output.
- Use plain, active sentences. One or two per option; put practical advice in `tip`.
- Check behaviour against `<tool> --help` and gdal.org for the current release.

## Add a classic tool

These aren't covered yet: `gdalmanage`, `gdalcompare.py`, `gdal_pansharpen.py`, `gdalmdiminfo`, `gdalmdimtranslate`, `rgb2pct.py`, `hsv_merge.py`, `validate_cloud_optimized_geotiff.py`, `validate_gpkg.py` and `sozip`. `node tests/run.mjs` prints the current list.


1. Write `data/classic/<tool>.json` following the schema.
2. Add its id to `data/classic/_index.json`.
3. Add a few worked examples, and run each one with a real GDAL before adding it.
4. Run `node tests/run.mjs`.

## Add a common job

Add an entry to `data/recipes.json`. `cmd` is a plain command line. The test suite checks that every flag in it is recognised.

## Code changes

There are no dependencies. Keep it that way: plain ES modules, plain CSS, and Node only for the build and tests.

To try your change, build and serve the site:

```sh
node scripts/build_pages.mjs
cd site && python3 -m http.server 8000
```

Before opening a pull request:

- Run `node tests/run.mjs`. GitHub runs it on every pull request too.
- Check the page in a browser at desktop and phone widths, in light and dark mode.
- Leave `site/` out of your commit. It's built output, and the maintainers rebuild it when they merge, which avoids conflicts between pull requests.

## Reporting problems

[Open an issue](https://github.com/capitalcodersinc/gdal-command-studio/issues) with a link to the page; the address includes the command, so it's usually all we need. For problems with GDAL itself, ask the [GDAL community](https://gdal.org/en/latest/community/index.html).

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
