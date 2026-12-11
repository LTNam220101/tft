"""Extract Set 19 gameplay data from tactics.tools and key it with Data Dragon ids.

Data Dragon (Set 19) has ids, names, costs and icons only; Community Dragon has no Set 19 yet. tactics.tools ships
its own data to the browser as static files and renders champion traits into the page HTML:

  https://ap.tft.tools/static/s19/data.js   units (stats, team planner code, ability numbers), items (recipes),
                                            augments (tier), unlocks, role -> best-in-slot items
  https://ap.tft.tools/static/s19/en.js     English strings (ability text, trait text with breakpoint rows, ...)
  https://tactics.tools/info/units          server-rendered champion cards, the only place with champion -> traits

3 requests (cached). tactics.tools terms do not mention scraping and the hosts publish no robots rules, but that is
silence, not permission: keep the output local until the owners confirm (it is gitignored).

Run (from repo root):
  uv run --python 3.12 --with beautifulsoup4 --with lxml --with requests \
    python scripts/set19-extract/extract_tft_tools.py [--refresh] [--out PATH]

The output is written only when every check passes (see `check` calls). Informational differences between the two
sources are recorded under `meta.differences`.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone

import requests
from bs4 import BeautifulSoup

import ddragon

STATIC = "https://ap.tft.tools/static/s19"
URLS = {
    "data": f"{STATIC}/data.js",
    "en": f"{STATIC}/en.js",
    "units": "https://tactics.tools/info/units",
}
UA = "Mozilla/5.0 (compatible; tft-planner-personal/1.0)"
HERE = os.path.dirname(os.path.abspath(__file__))
STATS = ("hp", "mana", "initialMana", "damage", "armor", "magicResist", "attackSpeed", "range")

session = requests.Session()
session.headers["User-Agent"] = UA


def fetch(url: str, cache_dir: str, refresh: bool) -> str:
    path = os.path.join(cache_dir, re.sub(r"[^A-Za-z0-9]+", "_", url))
    if not refresh and os.path.exists(path):
        return open(path, encoding="utf-8").read()
    r = session.get(url, timeout=60)
    r.raise_for_status()
    os.makedirs(cache_dir, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(r.text)
    time.sleep(1)
    return r.text


def parse_data_js(raw: str) -> dict:
    m = re.match(r"\s*window\.data19=JSON\.parse\(`(.*)`\)\s*;?\s*$", raw, re.S)
    if not m:
        raise ValueError("data.js: expected `window.data19=JSON.parse(`...`)`")
    if "\\" in m.group(1):
        # JS would interpret escapes inside the template literal before JSON.parse; not implemented.
        raise ValueError("data.js: template literal contains backslashes; unescape logic is needed")
    return json.loads(m.group(1))


def js_object(src: str, name: str) -> dict:
    """The JSON object assigned to `window.<name>` (string-aware brace matching)."""
    i = src.find(f"window.{name}")
    if i < 0:
        raise ValueError(f"en.js: window.{name} not found")
    j = src.index("{", i)
    depth, in_str, esc = 0, False, False
    for k in range(j, len(src)):
        c = src[k]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        elif c == '"':
            in_str = True
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return json.loads(src[j:k + 1])
    raise ValueError(f"en.js: unterminated object for {name}")


def parse_unit_cards(html: str) -> dict:
    """{lowercase unit key: [trait display names]} from the server-rendered /info/units cards."""
    soup = BeautifulSoup(html, "lxml")
    cards = soup.find_all(lambda t: t.name == "div" and "w-[291px]" in (t.get("class") or []))
    out = {}
    for c in cards:
        a = c.select_one('a[href*="/units/"]')
        key = a["href"].rsplit("/", 1)[-1]
        if key in out:
            raise ValueError(f"units page: duplicate card {key}")
        out[key] = [i["alt"][:-2] for i in c.find_all("img", alt=re.compile(r" 0$"))]
    return out


# A breakpoint row starts with a number marker after a row boundary: "(3)", "3)" or "(3<img/>)", following
# <row>, </row>, <br> or </bright>. Unnumbered <row> lines (e.g. Heartsteel's Bias list) are not breakpoints.
MARK = re.compile(r"(?:<row>|</row>|<br>|</bright>)\s*\(?(\d{1,2})(?:<img[^>]*/>)?\)\s*", re.I)


def parse_rows(desc: str) -> list:
    rows = []
    for m in MARK.finditer(desc):
        text = re.split(r"</?row>", desc[m.end():], maxsplit=1, flags=re.I)[0]
        text = re.sub(r"^(?:\s*<br>)+|(?:<br>\s*)+$", "", text.strip(), flags=re.I).strip()
        rows.append({"minUnits": int(m.group(1)), "text": text})
    return rows


class Problems(list):
    def check(self, ok: bool, msg: str):
        if not ok:
            self.append(msg)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="ignore cached files")
    ap.add_argument("--out", default=os.path.join(HERE, "set19-tft-tools.json"))
    ap.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "set19-extract-tft-tools"))
    args = ap.parse_args()

    raw = {k: fetch(u, args.cache, args.refresh) for k, u in URLS.items()}
    data = parse_data_js(raw["data"])
    i18n = {n: js_object(raw["en"], n) for n in
            ("s19SetInfoi18n", "s19Unitsi18n", "s19Traitsi18", "s19Itemsi18n", "s19Augmentsi18n")}
    cards = parse_unit_cards(raw["units"])
    dd = ddragon.get_set19(session)

    P = Problems()
    diffs = {}

    # ---- champions: data.js units == Data Dragon champions == page cards.
    # data.js casing differs from Data Dragon for some ids (DA_KaiSa19 vs DA_Kaisa19): key everything by the Data
    # Dragon id and keep the data.js id (`src_key`) for data.js' own i18n lookups.
    dd_lower = {k.lower(): k for k in dd["champion"]}
    src_key = {dd_lower.get(k.lower(), k): k for k in data["units"]}
    units = {k: data["units"][s] for k, s in src_key.items()}
    unlocks = {dd_lower.get(k.lower(), k): v for k, v in data["unlocks"].items()}
    P.check(set(units) == set(dd["champion"]),
            f"champion ids differ: only data.js {sorted(set(units) - set(dd['champion']))}, "
            f"only Data Dragon {sorted(set(dd['champion']) - set(units))}")
    lower_unit = {k.lower(): k for k in units}
    P.check(set(cards) == set(lower_unit), f"page cards vs data.js units: "
            f"{sorted(set(cards) ^ set(lower_unit))}")

    # ---- traits: data.js trait keys, name -> key
    trait_names = {k: v["name"] for k, v in data["traits"].items()}
    by_name = {}
    for k, n in trait_names.items():
        by_name.setdefault(n, []).append(k)
    P.check(all(len(v) == 1 for v in by_name.values()), f"duplicate trait names: {[n for n, v in by_name.items() if len(v) > 1]}")
    for k, n in trait_names.items():
        P.check(k in dd["trait"] and dd["trait"][k]["name"] == n, f"trait {k}: name/id differs from Data Dragon")
    diffs["traitsOnlyInDataDragon"] = sorted(set(dd["trait"]) - set(trait_names))
    diffs["traitsOnlyInTftTools"] = sorted(set(trait_names) - set(dd["trait"]))

    members = {k: [] for k in trait_names}
    champ_traits = {}
    for ck, names in cards.items():
        key = lower_unit.get(ck)
        if key is None:
            continue
        P.check(len(names) > 0, f"{key}: no traits on page")
        ids = []
        for n in names:
            hit = by_name.get(n)
            if not hit:
                P.append(f"{key}: trait {n!r} not in data.js traits")
                continue
            ids.append(hit[0])
            members[hit[0]].append(key)
        P.check(len(set(ids)) == len(ids), f"{key}: duplicate traits {names}")
        champ_traits[key] = ids

    # ---- champion records
    setinfo, ui18n = i18n["s19SetInfoi18n"], i18n["s19Unitsi18n"]
    codes = {}
    champions = []
    for key in sorted(units, key=lambda k: (dd["champion"].get(k, {}).get("cost", 0), dd["champion"].get(k, {}).get("name", k))):
        u = units[key]
        d = dd["champion"].get(key)
        if d is None:
            continue
        sk = src_key[key]
        P.check(u["name"] == d["name"], f"{key}: name {u['name']!r} vs Data Dragon {d['name']!r}")
        P.check(all(isinstance(u["stats"].get(s), (int, float)) for s in STATS), f"{key}: incomplete stats {u['stats']}")
        P.check(bool(ui18n.get(f"{sk}_ability")) and bool(ui18n.get(f"{sk}_desc")), f"{key}: ability name/description missing")
        try:
            code = int(u["code"], 16)
        except (TypeError, ValueError):
            P.append(f"{key}: bad team planner code {u.get('code')!r}")
            continue
        codes.setdefault(code, []).append(key)
        role_key = u.get("itemization")
        unlock = unlocks.get(key)
        details = u["ability"]["details"]
        champions.append({
            "key": key,
            "name": d["name"],
            "cost": d["cost"],
            "plannerCode": code,
            "stats": {s: u["stats"][s] for s in STATS if s in u["stats"] and not (s == "hp" and u["stats"][s] == 0)},
            "role": {"key": role_key, "name": setinfo.get(role_key)},
            "ability": {
                "name": ui18n.get(f"{sk}_ability"),
                "description": ui18n.get(f"{sk}_desc"),
                "details": [
                    {"label": ui18n.get(f"{sk}_details_{i}"), "values": vals} for i, vals in enumerate(details)
                ],
            },
            "isLocked": bool(unlock),
            "unlock": ({"conditions": unlock["parts"], **({"level": unlock["lvl"]} if "lvl" in unlock else {})}
                       if unlock else None),
            "traits": [{"id": t, "name": trait_names[t], "amount": 1} for t in champ_traits.get(key, [])],
        })
        P.check(bool(u.get("unlock")) == bool(unlock), f"{key}: unit.unlock flag vs unlocks table")
    dup_codes = {c: ks for c, ks in codes.items() if len(ks) > 1}
    P.check(not dup_codes, f"duplicate team planner codes: {dup_codes}")
    P.check(set(unlocks) == set(dd["unlockable"]),
            f"unlock sets differ: only tft.tools {sorted(set(unlocks) - set(dd['unlockable']))}, "
            f"only Data Dragon {sorted(set(dd['unlockable']) - set(unlocks))}")

    # ---- traits records (breakpoint rows come from the English trait text)
    ti18n = i18n["s19Traitsi18"]
    traits = []
    for k, name in sorted(trait_names.items(), key=lambda kv: kv[1]):
        desc = ti18n.get(f"{k}_desc")
        P.check(desc is not None, f"trait {k}: no description")
        rows = parse_rows(desc or "")
        P.check(rows or len(members[k]) <= 1, f"trait {k}: {len(members[k])} members but no breakpoint rows parsed")
        traits.append({
            "key": k,
            "name": name,
            "unique": (len(members[k]) == 1) if members[k] else None,
            "description": desc,
            "breakpoints": sorted({r["minUnits"] for r in rows}),
            "rows": rows,
            "members": sorted(members[k]),
        })
    diffs["traitsWithoutMembers"] = sorted(k for k in members if not members[k])
    diffs["statsHpMissing"] = sorted(c["key"] for c in champions if "hp" not in c["stats"])
    diffs["statsZeroKept"] = {
        c["key"]: [s for s, v in c["stats"].items() if v == 0 and s not in ("initialMana", "mana")]
        for c in champions if any(v == 0 and s not in ("initialMana", "mana") for s, v in c["stats"].items())
    }

    # ---- items: recipes (ids in `from` are 1-based indexes of the 10 components)
    items_raw = data["items"]
    comps = {v["id"]: k for k, v in items_raw.items() if "Component" in v["tags"]}
    P.check(sorted(comps) == list(range(len(comps))), f"component ids not 0..n-1: {sorted(comps)}")
    iitems = i18n["s19Itemsi18n"]
    items = []
    for k, v in items_raw.items():
        recipe = [comps.get(x - 1) for x in v["from"]]
        P.check(None not in recipe, f"item {k}: unresolved recipe {v['from']}")
        items.append({
            "key": k,
            "name": v["name"],
            "tags": v["tags"],
            "recipe": recipe,
            "description": iitems.get(f"{k}_desc"),
            "statLine": iitems.get(f"{k}_statLine"),
        })
    diffs["itemsOnlyInDataDragon"] = sorted(set(dd["item"]) - set(items_raw))
    diffs["itemsOnlyInTftTools"] = sorted(set(items_raw) - set(dd["item"]))

    lower_item = {k.lower(): k for k in items_raw}
    role_items = {}
    for role, lst in data["itemization"].items():
        resolved = [lower_item.get(x) for x in lst]
        P.check(None not in resolved, f"role {role}: unknown items {[x for x, r in zip(lst, resolved) if r is None]}")
        role_items[role] = resolved

    # ---- augments (keys are lowercase in tft.tools)
    aug18 = i18n["s19Augmentsi18n"]
    dd_aug_lower = {k.lower(): k for k in dd["augment"]}
    augments = []
    for k, v in data["augments"].items():
        augments.append({
            "key": dd_aug_lower.get(k, k),
            "name": v["name"],
            "tier": v["rank"],
            "picks": v["picks"],
            "tags": v["tags"],
            "description": aug18.get(f"{k}_desc"),
        })
        P.check(v["rank"] in (1, 2, 3), f"augment {k}: rank {v['rank']}")
    diffs["augmentsOnlyInDataDragon"] = sorted(set(dd_aug_lower.values()) - {a["key"] for a in augments})
    diffs["augmentsOnlyInTftTools"] = sorted(a["key"] for a in augments if a["key"] not in dd["augment"])

    if P:
        print(f"{len(P)} problem(s), nothing written:", file=sys.stderr)
        for p in P:
            print("  -", p, file=sys.stderr)
        sys.exit(1)

    out = {
        "meta": {
            "sources": URLS,
            "ddragonVersion": dd["version"],
            "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "counts": {
                "champions": len(champions), "traits": len(traits), "uniqueTraits": sum(t["unique"] is True for t in traits),
                "items": len(items), "augments": len(augments), "unlockable": len(unlocks),
            },
            "differences": diffs,
            "notes": [
                "Keys follow Data Dragon (identical to tft.tools keys, except augments which tft.tools lowercases).",
                "champions[].plannerCode is tft.tools' `code` (hex in the source) as an integer; whether it equals Riot's team_planner_code is unverified.",
                "champions[].ability.details[].values are per-star numbers (1 to 4 stars); label/description keep Riot markup (<colorX>, %i:scaleX%, <br>).",
                "traits[].unique means exactly one member. rows can repeat a minUnits (Pentakill's second 7 row).",
                "items[].recipe lists component keys; empty for components, radiants, artifacts, emblems from other sources.",
                "champions[].traits[].amount is 1: the page does not expose extra trait contribution.",
                "champions[].stats omits `hp` when tft.tools reports 0 (impossible value; see differences.statsHpMissing). statsZeroKept lists other zero stats that were kept.",
                "traits[].unique is null for traits with no member among the 94 champions (Seraphine's evolutions).",
                "augments[].key is the Data Dragon id when one exists; tft.tools-only augments keep tft.tools' lowercase key.",
            ],
        },
        "champions": champions,
        "traits": traits,
        "items": items,
        "roleItems": role_items,
        "augments": augments,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    c = out["meta"]["counts"]
    print(f"wrote {args.out}: ddragon {dd['version']}, {c['champions']} champions, {c['traits']} traits "
          f"({c['uniqueTraits']} unique), {c['items']} items, {c['augments']} augments, {c['unlockable']} unlockable")
    for k, v in diffs.items():
        if v:
            shown = list(v.items()) if isinstance(v, dict) else list(v)
            print(f"  {k}: {len(v)} {shown[:6]}{' ...' if len(v) > 6 else ''}")


if __name__ == "__main__":
    main()
