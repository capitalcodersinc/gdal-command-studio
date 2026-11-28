#!/usr/bin/env python3
"""Regenerate the machine-built catalogs from the GDAL installed on this machine.

    python3 scripts/build_catalog.py

Writes:
  data/modern.json   every `gdal ...` command, its arguments, aliases and positional order
  data/drivers.json  every driver with extensions, capabilities and its
                     creation / layer-creation / open options

Needs GDAL >= 3.11 on PATH (`gdal --json-usage`). Python standard library only.
"""
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

# Commands that need an interactive pipeline editor; listed but not yet buildable in the form UI.
PIPELINE_CMDS = {"gdal pipeline", "gdal raster pipeline", "gdal vector pipeline"}
# Generic options the app renders itself, or that make no sense in a builder.
SKIP_ARGS = {"help", "json-usage", "help-doc", "drivers", "version"}


def run(args):
    p = subprocess.run(args, capture_output=True, text=True)
    return p.stdout + p.stderr


def gdal_version():
    out = run(["gdal", "--version"]).strip()
    m = re.search(r"GDAL (\S+)", out)
    return m.group(1).rstrip(",") if m else out


HELP_LINE = re.compile(r"^  (-[^<\s][^<]*?)(?:\s+(<.*?>(?:,<.*?>)*(?:\.\.\.)?))?\s{2,}(.*)$")


def parse_help(text):
    """Return (positional_names_in_order, {name: [aliases]}, usage_line)."""
    usage = ""
    positionals, aliases = [], {}
    section = None
    for line in text.splitlines():
        if line.startswith("Usage:"):
            usage = line[len("Usage:"):].strip()
            continue
        if line and not line.startswith(" "):
            section = line.rstrip(":")
            continue
        m = HELP_LINE.match(line)
        if not m:
            continue
        flags = [f.strip() for f in m.group(1).split(",") if f.strip().startswith("-")]
        longs = [f for f in flags if f.startswith("--")]
        if not longs:
            continue
        # canonical name = the longest -- form whose name appears in JSON; resolved later
        key = tuple(flags)
        for f in flags:
            aliases.setdefault(f.lstrip("-"), key)
        if section == "Positional arguments":
            positionals.append(key)
    return positionals, aliases, usage


def json_safe(v):
    """JSON has no Infinity/NaN; GDAL uses them for 'no limit' defaults."""
    if isinstance(v, float) and (v != v or v in (float("inf"), float("-inf"))):
        return None
    if isinstance(v, list):
        return [json_safe(x) for x in v]
    return v


def slim_arg(a, alias_map, positional_keys):
    name = a["name"]
    out = {"name": name, "type": a["type"], "desc": a.get("description", "")}
    key = alias_map.get(name)
    if key:
        others = [f for f in key if f.lstrip("-") != name]
        if others:
            out["aliases"] = others
    for k_src, k_dst in (
        ("required", "required"), ("category", "cat"), ("default", "default"), ("choices", "choices"),
        ("metavar", "metavar"), ("min_value", "min"), ("max_value", "max"),
        ("min_count", "minCount"), ("max_count", "maxCount"),
        ("packed_values_allowed", "packed"), ("repeated_arg_allowed", "repeat"),
        ("mutual_exclusion_group", "mutex"), ("mutual_dependency_group", "mutdep"),
        ("depends_on", "dependsOn"), ("dataset_type", "datasetType"),
    ):
        if k_src in a and a[k_src] not in (None, False, "") and not (k_src == "max_count" and a[k_src] > 1_000_000):
            v = json_safe(a[k_src])
            if v is not None:
                out[k_dst] = v
    if out.get("cat") == "Base":
        del out["cat"]
    meta = a.get("metadata") or {}
    if "required_capabilities" in meta:
        out["driverCaps"] = meta["required_capabilities"]
    if a.get("min_value_is_included") is False:
        out["minExclusive"] = True
    if a.get("max_value_is_included") is False:
        out["maxExclusive"] = True
    if key and key in positional_keys:
        out["positional"] = positional_keys.index(key)
    return out


def leaf_commands(node, path, acc):
    subs = node.get("sub_algorithms") or []
    if not subs and path:
        acc.append((path, node))
    for s in subs:
        leaf_commands(s, path + [s["name"]], acc)


def build_modern():
    usage = json.loads(run(["gdal", "--json-usage"]))
    leaves = []
    leaf_commands(usage, ["gdal"], leaves)
    leaves = [(p, n) for p, n in leaves if len(p) > 1]

    def one(item):
        path, node = item
        cmd = " ".join(path)
        positionals, alias_map, usage_line = parse_help(run(path + ["--help"]))
        args = []
        for group in ("input_arguments", "input_output_arguments", "output_arguments"):
            for a in node.get(group, []):
                if a["name"] in SKIP_ARGS:
                    continue
                args.append(slim_arg(a, alias_map, positionals))
        # the help file includes --quiet/--config in "Common"; JSON marks them category Common
        section = path[1] if len(path) > 2 else ("dataset" if path[1] in ("info", "convert") else path[1])
        return {
            "id": cmd,
            "path": path,
            "group": section,
            "desc": node.get("description", ""),
            "docs": node.get("url", ""),
            "usage": usage_line,
            "pipeline": cmd in PIPELINE_CMDS,
            "args": args,
        }

    with ThreadPoolExecutor(8) as ex:
        cmds = list(ex.map(one, leaves))
    return cmds


def parse_option_list(xml_text):
    if not xml_text:
        return []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    opts = []
    for o in root.findall("Option"):
        d = {"name": o.get("name")}
        for k in ("type", "description", "default", "min", "max", "scope"):
            if o.get(k):
                d["desc" if k == "description" else k] = o.get(k)
        vals = [v.text for v in o.findall("Value") if v.text]
        if vals:
            d["values"] = vals
        opts.append(d)
    return opts


def extract_block(text, tag):
    m = re.search(rf"<{tag}\b.*?</{tag}>|<{tag}\s*/>", text, re.S)
    return m.group(0) if m else ""


def build_drivers():
    drivers = json.loads(run(["gdal", "--drivers"]))

    def one(d):
        name = d["short_name"]
        scopes = d.get("scopes", [])
        info = run(["gdalinfo" if "raster" in scopes else "ogrinfo", "--format", name])
        if "raster" in scopes and "vector" in scopes:
            info += run(["ogrinfo", "--format", name])
        out = {
            "name": name,
            "long": d.get("long_name", ""),
            "scopes": scopes,
            "caps": d.get("capabilities", []),
        }
        if d.get("file_extensions"):
            out["ext"] = d["file_extensions"]
        m = re.search(r"Help Topic: (\S+)", info)
        if m:
            out["docs"] = "https://gdal.org/" + m.group(1)
        for tag, key in (("CreationOptionList", "co"), ("LayerCreationOptionList", "lco"), ("OpenOptionList", "oo")):
            opts = parse_option_list(extract_block(info, tag))
            if opts:
                out[key] = opts
        return out

    with ThreadPoolExecutor(8) as ex:
        return sorted(ex.map(one, drivers), key=lambda d: d["name"].lower())


# Coordinate systems offered in the CRS picker. Names and areas come from the local PROJ database.
CRS_FEATURED = [
    ("EPSG:4326", "Latitude/longitude on WGS 84. What GPS and most web data use."),
    ("EPSG:3857", "Web Mercator. What Google, OpenStreetMap and most web map tiles use."),
    ("EPSG:4269", ""), ("EPSG:4617", ""), ("EPSG:4258", ""), ("EPSG:4283", ""), ("EPSG:7844", ""),
    ("EPSG:4167", ""), ("EPSG:3395", ""), ("EPSG:8857", "Equal-area world map projection."),
    ("ESRI:54009", "Equal-area world map projection."), ("EPSG:3978", ""), ("EPSG:3979", ""),
    ("EPSG:3347", ""), ("EPSG:5070", ""), ("EPSG:3338", ""), ("EPSG:27700", ""),
    ("EPSG:2154", ""), ("EPSG:3035", ""), ("EPSG:3577", ""), ("EPSG:2193", ""), ("EPSG:3031", ""),
    ("EPSG:3413", ""),
]
CRS_FAMILIES = (
    [f"EPSG:{32600 + z}" for z in range(1, 61)]
    + [f"EPSG:{32700 + z}" for z in range(1, 61)]
    + [f"EPSG:{26900 + z}" for z in range(1, 24)]
    + ["EPSG:3154", "EPSG:3155", "EPSG:3156", "EPSG:3157", "EPSG:2955", "EPSG:2956", "EPSG:2957",
       "EPSG:3158", "EPSG:3159", "EPSG:3160", "EPSG:2958", "EPSG:2959", "EPSG:2960", "EPSG:2961", "EPSG:2962"]
    + [f"EPSG:{25800 + z}" for z in range(28, 39)]
    + [f"EPSG:{28300 + z}" for z in range(48, 59)]
    + [f"EPSG:{7800 + z}" for z in range(46, 60)]
)


def crs_entry(code_note):
    code, note = code_note
    wkt = run(["projinfo", code, "-o", "WKT2_2019", "--single-line", "-q"])
    m = re.match(r'\s*\w+\["([^"]+)"', wkt)
    if not m:
        print(f"  ! {code} unknown to PROJ, skipped", file=sys.stderr)
        return None
    area = re.search(r'AREA\["([^"]*)"\]', wkt)
    unit = re.findall(r'(?:LENGTHUNIT|ANGLEUNIT)\["([^"]+)"', wkt)
    d = {"code": code, "name": m.group(1)}
    if area:
        d["area"] = area.group(1).rstrip(".")
    if unit:
        d["unit"] = unit[-1]
    if note:
        d["note"] = note
    return d


def build_crs():
    items = [(c, n) for c, n in CRS_FEATURED] + [(c, "") for c in CRS_FAMILIES]
    with ThreadPoolExecutor(8) as ex:
        out = [d for d in ex.map(crs_entry, items) if d]
    featured = {c for c, _ in CRS_FEATURED}
    for d in out:
        if d["code"] in featured:
            d["featured"] = True
    return out


def main():
    version = gdal_version()
    print(f"GDAL {version}", file=sys.stderr)
    modern = build_modern()
    (DATA / "modern.json").write_text(json.dumps({"gdal": version, "commands": modern}, separators=(",", ":"), allow_nan=False))
    print(f"  data/modern.json: {len(modern)} commands", file=sys.stderr)
    drivers = build_drivers()
    (DATA / "drivers.json").write_text(json.dumps({"gdal": version, "drivers": drivers}, separators=(",", ":")))
    print(f"  data/drivers.json: {len(drivers)} drivers", file=sys.stderr)
    crs = build_crs()
    (DATA / "crs.json").write_text(json.dumps({"crs": crs}, separators=(",", ":"), ensure_ascii=False))
    print(f"  data/crs.json: {len(crs)} coordinate systems", file=sys.stderr)


if __name__ == "__main__":
    main()
