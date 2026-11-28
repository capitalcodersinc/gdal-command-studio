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

1. Write `data/classic/<tool>.json` following the schema.
2. Add its id to `data/classic/_index.json`.
3. Run `node tests/run.mjs`.

## Add a common job

Add an entry to `data/recipes.json`. `cmd` is a plain command line. The test suite checks that every flag in it is recognised.

## Code changes

There's no build step and no dependencies. Keep it that way: plain ES modules, plain CSS. Run `node tests/run.mjs` before opening a pull request, and check the page in a browser at desktop and phone widths, in light and dark mode.
