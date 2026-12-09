"""Riot Data Dragon access for the Set 19 extractors (official source: ids, names, costs, icons, unlock list)."""
import re

import requests

DDRAGON = "https://ddragon.leagueoflegends.com"
FILES = ("tft-champion", "tft-trait", "tft-item", "tft-augments", "tft-unlockable")


def get_set19(session: requests.Session) -> dict:
    """Newest Data Dragon version whose tft-champion ids are all Set 19 (`...19`).

    Returns {"version", "champion", "trait", "item", "augment", "unlockable"}; each value maps id -> entry.
    """
    versions = session.get(f"{DDRAGON}/api/versions.json", timeout=60).json()
    for v in versions[:6]:
        r = session.get(f"{DDRAGON}/cdn/{v}/data/en_US/tft-champion.json", timeout=60)
        if r.status_code != 200:
            continue
        champs = r.json()["data"]
        if champs and all("19" in k for k in champs):
            out = {"version": v, "champion": champs}
            for name, key in (("tft-trait", "trait"), ("tft-item", "item"),
                              ("tft-augments", "augment"), ("tft-unlockable", "unlockable")):
                out[key] = session.get(f"{DDRAGON}/cdn/{v}/data/en_US/{name}.json", timeout=60).json()["data"]
            return out
    raise RuntimeError(f"no Data Dragon version with Set 19 champions among {versions[:6]}")


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())
