# Set 19 migration plan

Branch: `feat/set-19-support`. Written 2026-12-03, before any code change.

Goal: make the app (optimizer, builder, roll game, player page, 3D board) work on Set 19, whose data is exported by Riot's new "TFT Unreal" pipeline instead of the old Hextech pipeline that Set 18 and earlier used.

## 1. Status of the data (verified 2026-12-03)

| Source | Set 19 data | Notes |
|---|---|---|
| Data Dragon `16.23.1` (`ddragon.leagueoflegends.com/cdn/16.23.1/data/en_US/`) | **Yes** | 94 champions, 50 traits, 171 items, 345 augments, 25 encounters, 32 unlockables. Only Set 19 is included; `16.22.1` and older still hold Sets 17/18 (344 champions). |
| Community Dragon `pbe` / `latest` | **No** | `sets` stops at `18`; `tftchampions-teamplanner.json` has only `TFTSet17`/`TFTSet18`; `tfttraits.json` has no `TFTSet19`; no `DA_*19` ids anywhere. Only cosmetics exist (`tftmapskins.json` group `Set19`, "Set 19 Welcome Token"). |
| Patcher CDN (`DATA/FINAL/*.wad.client`), `live` and `pbe` | **No** | Wads stop at `TFTSet18`; `pbe` manifest is identical to `live`. |
| Riot `tft-match-v1` | Not checked | Needs `RIOT_API_KEY`. Unknown which `character_id` format Set 19 matches use. |

Consequence: the structure of Set 19 (ids, names, cost, icons, augments, items) is available today. The gameplay numbers the app depends on are not (see section 3).

## 2. What Riot changed in Data Dragon (from the Riot TFT docs)

Source: <https://developer.riotgames.com/docs/tft#tft-data-dragon-changes-beginning-with-set-191-on-december-1-2026>

| Change | Effect on this repo |
|---|---|
| Updates follow the TFT patch schedule; each release has only the live set | Seed cannot read old sets from the latest release. Older sets need an archived version. |
| Removed: `tft-anomalies.json`, `tft-hero-augments.json`, `tft-six-cost-drop-rates-data.json`, `tft-region-portals.json` | Not used by the repo today. Nothing to remove, but do not add consumers. |
| Spritesheets removed; image objects lose `sprite`, `x`, `y`, `w`, `h` | Use `img/<image.group>/<image.full>` only. Repo does not use sprites. |
| Locales `el_GR`, `id_ID`, `ro_RO` removed | Repo is English only. No change. |
| `tft-champion.json` image has `icon` (square, 128x128) besides `full` (splash, 256x152) | Use `icon` for the square portrait the UI shows everywhere (`iconPath`). |
| New `tft-encounters.json` (`{ id: { name } }`, no image/short description) | New data, not needed for existing features. |
| Image sizes vary (items 64 to 512, augments 256, trait icons 32x32 observed) | UI must not assume sizes. Trait icons at 32px are small for big renders. |
| Top-level `version` becomes TFT Unreal patch, e.g. `19.1.0` | Observed file is still `16.23.1`. Do not parse `version` as a League patch. |
| Ids use TFT Unreal names: `DA_19_Ahri`, `DA_Gnar19` | See ids below. `TFT19_*` does not exist. |
| `tft-stage-round-data.json` gets a game-mode layer (`data.Standard19.stages`) | Not used by the repo. Enumerate keys if ever used. |
| `tft-unlockable.json` conditions: only `name`, `description`, `requiredValue` | New source for locked champions. |
| Description markup: `<img id="Icon.X"/>` replaces `%i:X%`; `<br>` becomes `\r\n`; `<rules>` and `<Rules>` both appear | Affects every text cleaner (section 4.4). |
| `image.full` can be `""` | Treat as missing. |
| Queue image dir is `img/tft-queue-type` | Not used by the repo. |

### Observed in the live files (not in the docs)

- Id style is mixed inside Set 19: `DA_19_Ahri`, `DA_Alistar19`, `DA_AkaliKDA19`, `DA_Akali_TrueDamage19` for champions; `DA_KDA19`, `DA_Amumu19_UniqueTrait`, `DA_Seraphine19_IndieTrait` for traits; `DA_Arcanist19_Emblem` for emblems; `DA_19_AimHigh` and `DA_Jazz19_DigOnThis` for augments. Never derive meaning from a prefix or suffix pattern except `DA_` and `19`.
- Two champions are named Akali (K/DA and True Damage). `name` is not a unique key.
- `<rules>` blocks close with `</>`, not `</rules>`: `"...<rules>Have Heartsteel allies deal damage...!</>"`. The current regex `/<rules>[\s\S]*?<\/rules>/gi` does not match, so the rules text leaks into descriptions.
- Augment descriptions are already resolved text (0 of 345 contain `@var@`). 46 contain `\r\n`.
- Unlock descriptions contain `<img id="Icon.KDA"/>`-style tags.
- Data Dragon has no champion-to-trait link, no stats, no abilities, no trait breakpoints, no augment tier, no item recipes or effects.

## 3. Data gaps and where each can come from

| Field the app uses | Used by | Data Dragon | Other source |
|---|---|---|---|
| `champion.traits[]` (id, name, amount) | optimizer, builder, roll display | No | Community Dragon (when it adds Set 19); game files (`TFTSet19.wad.client`, when published); `tft-match-v1` (inferred, inexact) |
| `champion.stats` (hp, damage, armor, mr, as, mana, range, crit) | champion tooltips, role scoring | No | Same as above |
| `champion.ability` (name, desc, variables) | role scoring (`profileChampionKit`), tooltips | No | Same as above |
| `trait.effects` (breakpoints), `innateConstants`, `description` | optimizer scoring, trait tooltips | No | Same as above |
| `item.composition`, `item.effects`, `item.desc` | item helper, BiS scoring | No (only id, name, icon) | Same as above |
| `augment.tier`, `associatedTraits`, `effects` | augments modal | No (id, name, description, icon only) | Same as above |
| `champion.isLocked` | roll game filters locked champions | Yes, from `tft-unlockable.json` keys | None needed |
| Cost, name, icon, augment text, item name/icon | everything | Yes | None needed |

Decision: no source today provides the missing rows. Two phases:

- **Phase A, available now (Data Dragon only):** seed champions (key, name, cost, icon, isLocked), traits (key, name, icon), items (key, name, icon, emblem/component classification by id and name), augments (key, name, description, icon).
- **Phase B, blocked on Community Dragon or game files:** traits per champion, stats, abilities, breakpoints, recipes, item effects, augment tier. The optimizer and builder trait counting cannot work without `champion.traits`, so they ship only after Phase B.

Phase B parsers will be written once real data exists. Writing them against guessed shapes is how the Set 18 code came to depend on `sets['18']` and `TFT18_` prefixes, so no placeholder parsers are added now.

Monitor for Phase B: poll (a) `tftsets.json` `mDefaultSet`, (b) `tftchampions-teamplanner.json` keys, (c) `cdragon/tft/en_us.json` `sets` keys, (d) `TFTSet19.wad.client` in the patcher manifest.

### 3.1 Third-party stopgap for `champion.traits` (found 2026-12-03)

Set 19 is **Prismatic Tour** (PBE 17/11/2026, live 2/12/2026), not a reuse of an older set. Blitz publishes the full roster with trait membership and breakpoints (<https://blitz.gg/tft/articles/tft-set-19-champions-traits-unlocks>, "numbers are the PBE build's"):

- 14 bands with members and breakpoints (e.g. Ionic Spark 3/5/7/10, Heartsteel 1/3/5/7, Rock 3/4/5/7).
- 19 solo-artist traits, one champion each, with cost.
- 14 classes with breakpoints but, in the part read, without member lists (those are on its per-trait pages).
- 94 champions: 15/18/16/22/19/4 at costs 1/2/3/4/5/**7**. There are no 6-costs.

Blitz is a third-party page (PBE numbers, can drift from live), HTML only, and carries no stats or ability numbers. It was the first stopgap and is superseded by the extractor below.

#### Third-party terms (checked 2026-12-09)

| Site | Terms on automated use / copying |
|---|---|
| tft.ninja | Prohibits "automated systems to scrape or extract content … without permission"; personal, non-commercial use with attribution. |
| Blitz (incl. `utils.iesdev.com` JSON) | No "modify or copy the materials", no mirroring on another server, no "public display (commercial or non-commercial)". |
| TFTFlow | No copy, reproduce, distribute or derivative works. |
| tactics.tools / tft.tools | Terms do not mention scraping or copying; no robots rules on `ap.tft.tools`; `robots.txt` on `tactics.tools` has no `Disallow`. Silence is not permission. |
| LoLChess | Terms page not found (`/terms` 404); `robots.txt` allows `/`. Not used. |

`scripts/set19-extract/extract_ninja.py` (tft.ninja) was written before its terms were read and breaks them. It and its output are gitignored, stay local, and must not be run again or committed unless tft.ninja grants permission. It served only as an independent cross-check below.

#### Extractor: `scripts/set19-extract/extract_tft_tools.py` (tactics.tools)

Reads three public files, cached: `ap.tft.tools/static/s19/data.js` and `en.js` (the data the tactics.tools front end loads) and the server-rendered `tactics.tools/info/units` cards (the only source of champion to traits). Output `scripts/set19-extract/set19-tft-tools.json` is **gitignored until the owners confirm use**. Shared Data Dragon access is in `scripts/set19-extract/ddragon.py` (official, committed). Run: `uv run --python 3.12 --with beautifulsoup4 --with lxml --with requests python scripts/set19-extract/extract_tft_tools.py` (`--refresh` bypasses the cache).

It writes only if every check passes: 94 champions identical in `data.js`, Data Dragon and the page cards; every card has traits that exist in `data.js`; stats present; planner codes unique; the unlock list equals Data Dragon's `tft-unlockable`; every trait with 2+ members has parsed breakpoint rows; recipes resolve to components; augment tiers are 1 to 3.

Provides (all keyed by Data Dragon ids): champion cost, **traits**, **stats** (hp, mana, initialMana, damage, armor, magicResist, attackSpeed, range), **plannerCode**, role, **ability** name/description and per-star numbers (1 to 4 stars), unlock conditions; trait text with **breakpoint rows** and members; **item recipes** (component keys), item text and stat lines; role to best-in-slot items; **augment tier** (1 to 3), pick stages and text. Still missing: crit stats, numeric trait constants, ability variable names, augment effects.

Cross-checks done by hand against independent sources (not part of the script):

- champion to traits: identical to tft.ninja for 94/94 champions.
- trait breakpoints: identical to tft.ninja for every trait that has rows; 19 unique traits have no row (breakpoint 1 implied).
- `plannerCode`: equals Blitz's `code` for 93/93 (Blitz has no Seraphine record). Not tested against the game's planner import.
- stats: Ahri equals tft.ninja's page; all 94 equal LoLChess's values (read via the public `nkhoit/tftkit` file, unlicensed, not copied) except the four `hp` values below.
- unlocks: 32, equal to Data Dragon (tft.ninja's 36 includes Galio, Nasus, Renata Glasc, Syndra; Blitz also treated Nasus and Renata as unlocked from the start).

Known data caveats:

- **`hp` is 0 in tft.tools for Tibbers, Locke, Shyvana and Sona** (Sona's damage is 0 too, kept). The script omits `hp` for them and lists them in `meta.differences.statsHpMissing`. LoLChess shows 1000 for all four, which looks like a placeholder; real values still unknown.
- **Ability numbers differ between sources**: Ahri's first damage is 27/40/400 on tft.tools and Blitz but 28/42/400 on tft.ninja (build 19.1.0.6056524, 1 Dec). tft.tools' file was last modified 9 Dec, so a later balance patch is the likely cause (unverified). Use one source consistently and re-extract after each patch.
- `traits[].rows` can repeat a `minUnits` (Prismatic variants such as Pentakill's second 7 row, True Damage A-Side/B-Side). `breakpoints` is the distinct list; do not assume one row per breakpoint.
- Data Dragon has `DA_MysticInstrument19` and tft.tools has no member for Seraphine's two evolution traits (`unique` is null for them).
- Trait and unit markup (`<row>`, `<colorX>`, `%i:scaleX%`, `<br>`) is kept raw; the shared description cleaner (4.4) must handle it.
- `champions[].traits[].amount` is always 1.

Set 19 rules that the current optimizer/builder cannot express (all from the same page):

- **Cost 7 exists.** `src/routes/roll.tsx` filters `cost <= 5` and `Cost` in `src/rollGame/engine.ts` is 1-5; shop odds, pool sizes and the `COST_COLOR` maps need a 7-cost row. All four 7-costs (Baron Nashor, Rakan, Smeech, Sona) are locked.
- **Baron Nashor takes 2 team slots** (replaces the Elder Dragon rule, same `slotCost` mechanism).
- **K/DA counts total star levels**, not champions (breakpoints 3/5/7/10/13/15/21).
- **Olaf is in two bands** (Pentakill and Rock); several champions belong to a band and a class.
- **Sona takes the trait of a band you choose**; **Collab moves to different champions each game**; **Seraphine has three evolving traits** (Indie, Rising Star, Superstar). These need explicit modeling or an exclusion decision.
- **Prismatic tiers no longer come from emblems**: you pick one of five Prismatic traits and finish its quests. The emblem picker on `/` loses meaning for those.

## 4. Repo changes

### 4.1 Single source for the set (clean cutover)

**Done (branch `feat/set-19-support`):** the active set lives in the `sets` table, not in code. `convex/gameConfig.ts` / `ACTIVE_SET_KEY` are gone; queries default to the active set, actions use `loadActiveSetData`, the UI reads it with `api.sets.getActive` (model folder = `setKey`). Switching sets is `sets:setActive`, no deploy. `insertAll` records provenance (`source`, `dataLevel`, `seededAt`) and a set new to `sets` becomes active only if none is. Verified on the dev deployment: backfill, switching 17/18, the no-active-set error, and reseed semantics (below).

**Deploy order:** the branch must not reach production before `sets:backfill` has run there, otherwise every default query throws "No active set". Run `npx convex deploy`, then `npx convex run --prod sets:backfill '{"activeSetKey":"TFTSet18"}'`, immediately.

`insertAll` reseed rules (verified with a throwaway set): rows of that set absent from the payload are deleted for all four tables; an empty incoming table is left alone; `isLocked`, `unique`, `isRegion` keep their hand-edited value unless the payload supplies one; `detailedRole` is always kept; `name`/`patch` are not erased by a seed that omits them.

Still to do here: `seed.ts` hardcodes (`SET_CHAMPIONS_KEY`, `SET_TRAITS_FILTER`, `CHAMPION_PATH_PREFIXES`, `TEAMUP_TRAIT_ID_PREFIX`, `ITEM_NAMEID_PREFIXES`, `sets['18']`, `number === 18`, `set18Champions`, `set18AugmentKeys`, `SET_NAME`) and the `--set` default of `scripts/tft-models/build_models.py`.

- The Convex `setKey` for Set 19 is `TFTSet19` (also the model folder name). Data Dragon does not name the set, so the key is ours.
- Derive everything else in `seed.ts` from one set number, and rename the `set18*` identifiers.
- Set 18 rows stay in the database (tables are multi-set by `setKey`). Reseeding Set 18 exactly is not guaranteed because `seed.ts` reads Community Dragon's moving `pbe` folder; treat the Convex rows as the archive (`npx convex export` first).

### 4.2 `convex/mutations/seed.ts`

Add a Data Dragon reader for Set 19 and keep it separate from the Community Dragon reader.

- Version: take the newest entry of `api/versions.json` that actually has Set 19 (check `tft-champion.json` ids contain `19`), not blindly `[0]`.
- Files: `tft-champion`, `tft-trait`, `tft-item`, `tft-augments`, `tft-unlockable`. `tft-encounters` is optional.
- Champions: `key = id`, `name`, `cost`, `iconPath = <base>/img/tft-champion/<image.icon>`. Do not filter by `Characters/DA_` path prefix (no `path` field). Set `isLocked = id in tft-unlockable`.
- Dedup by `key`, never by `name` (two Akalis).
- Traits: `key = id`, `name`, `iconPath = <base>/img/tft-trait/<image.full>`. `unique` is a separate mutation today, so derive it from the id suffix (`_UniqueTrait`, `_IndieTrait`, `_RisingStarTrait`, `_SuperstarTrait`) or leave to that mutation. Decide after Phase B data shows how unique traits are marked.
- Items: keep the type classification (`emblem` via `_Emblem`, `radiant` via `Radiant`, `artifact` via `Artifact_`, component via `Component_`); drop `Recipe`, `Consumable`, placeholders as today. `TFT_Emblem_CHANGEME` and `DA_ZZRotPortal` are placeholders and must be skipped.
- Augments: `key = id`, description from `description` (already resolved), icon from `img/tft-augment/<image.full>`. `tier` has no source; see open question 3.
- Skip entries whose `image.full` is empty (leave `iconPath` undefined).
- Phase A inserts into the same `setKey` (`TFTSet19`) with the Community Dragon fields left undefined. When Phase B data arrives, the Community Dragon pass fills them via the existing upsert. Both passes must be idempotent on `(setKey, key)`; `insertAll` already is.

**Set 19 preview import:** `node scripts/set19-extract/import_set19.mjs` validates the tactics.tools snapshot against its pinned Data Dragon release. To seed a Convex deployment, run `node scripts/set19-extract/import_set19.mjs --cloud-dir <project-dir>` (the project dir must have its own `.env.local` configured by `npx convex dev`, e.g. the repo root for `dev:keen-cardinal-324`): it writes a throwaway `internalAction` that forwards the payload to `mutations/seed:insertAll` and runs it via `npx convex run --push` (reuses the CLI's own login, no admin key or deployment URL needed), then deletes the temp files. A local self-hosted backend instead uses `--apply` with `CONVEX_SELF_HOSTED_URL` / `CONVEX_SELF_HOSTED_ADMIN_KEY` set, talking to the deployment directly over HTTP with the admin key. Either way the importer writes only `TFTSet19`, defaults to `archivedOnly: true` (never touches which set is active), and refuses to reseed while that set is active unless `--refresh-active` is also passed. Activate with `npx convex run sets:setActive '{"setKey":"TFTSet19"}' --push` (run from the same project dir) when you want the frontend pointed at that deployment to show Set 19 instead of Set 18. Set 19 stays `partial`: Builder and Optimizer model the static roster, K/DA star contributions and Baron’s two slots, but not Collab rotations, Sona's chosen band, Seraphine evolutions or Prismatic quests. `/roll` practices selected unlockables as already unlocked; it does not simulate quests. Set 19 uses portrait tokens because there are no `.glb` models.

On the Set 19 Optimizer, choose the champions that gained Collab in the current game to add that trait to the search. Unlock Smeech searches level-9 boards with at least nine non-unique traits active, without using Smeech. Unlock tooltips use the pinned Data Dragon conditions. To refresh a Set 19 snapshot already active on a local backend, use `--apply --refresh-active`.

### 4.3 Image URLs

`src/utils.ts#getImageUrl` lowercases the path and prefixes `VITE_CDRAGON_PATCH`. Data Dragon file names are case-sensitive (`DA_Gnar19.png`), so lowercasing breaks them.

- Store absolute Data Dragon URLs in `iconPath` at seed time. `getImageUrl` already returns `http*` paths unchanged, so no client change is needed for champions, traits, items, augments.
- `getSummonerIconUrl` still uses Community Dragon; leave it.
- `VITE_CDRAGON_PATCH` stays for the Set 18 rows and profile icons.
- Trait icons are 32x32. Check the builder and optimizer renders (`w-4`, `w-5`, `w-6` classes are fine; bigger ones will blur).

### 4.4 Description cleaning

The same ad-hoc cleaners are copied in `convex/optimizerRoles.ts`, `src/championStatsHelper.ts`, `src/traitTooltip.ts` and `seed.ts`. They only know the legacy format.

Required for any text from Data Dragon (and future Community Dragon Unreal exports):

- Strip or map `<img id="Icon.X"/>` (e.g. `Icon.TrueDamage` to the trait name or nothing).
- Convert `\r\n` to `\n` before the `\n{3,}` collapse (already done in `seed.ts`, not in the client helpers).
- Remove `<rules>…</>` and `<Rules>…</Rules>` blocks. Terminator can be `</>`. Match both cases.
- Keep legacy handling until Set 18 rows are dropped from the app.

Put one shared helper in `convex/` and import it from `src/` with the existing `../convex/...` pattern (as `gameConfig` is imported today), replacing the four copies.

### 4.5 Set-specific gameplay code

| Location | Set-specific logic | Action |
|---|---|---|
| `convex/optimizerRoles.ts` `isElderDragon`, `getChampionSlotCost`, `isRiftbeastTrait`, role map keyed `TFT18_*` | Elder Dragon takes 2 board slots (Set 18) | Remove for Set 19. Find out whether Set 19 has any multi-slot unit (open question 4). The `TFT18_*` role map is stale (Set 18 keys are `DA_*18`). Delete or replace. |
| `src/routes/index.tsx`, `src/routes/builder.tsx` | Hardcoded `DA_18_ElderDragon` for slots and badge | Replace with the `slotCost` coming from the backend (already returned by `optimizer.ts`). |
| `convex/optimizer.ts` ~L682 | `setKey === 'TFTSet17'` Miss Fortune optional-trait logic | Leave (Set 17 only). Check whether Set 19 Miss Fortune (unique trait `8-Bit`) needs similar handling. |
| `convex/optimizerSetBonuses.ts` | `TFTSet16` bonuses | Leave. Add a Set 19 case only if the set needs one. |
| `src/rollGame/engine.ts` | Shop odds per level, pool sizes per cost, XP curve | Re-verify against Set 19 patch notes. Data Dragon does not carry them. Unchanged unless Riot changed them. |
| `convex/riot.ts` | Lowercases `unit.character_id` and `trait.name` and matches DB keys | Depends on the id format of Set 19 matches (open question 5). Trait lookup is by `trait.name`, but Set 19 trait ids are `DA_…19` and API `trait.name` may be an id. |

### 4.6 3D models (`scripts/tft-models`)

- Needs `TFTSet19.wad.client`, which is not published yet. Blocked.
- `build_models.py` reads `data/characters/<key.lower()>/skins/skin0.bin`. Set 19 ids follow that path convention only if the in-wad folder equals the lowercased champion id; verify on the first wad.
- Until models exist, the scene falls back to the portrait token (already supported), so the app still renders.
- Update the README example (`--set TFTSet18`) and the `--set` default.

### 4.7 Docs

Update `CLAUDE.md` (done for the `sets` table and switching; still open: the Data Dragon source and its limits, seed instructions for Set 19, the removed `TFT18_`/`sets['18']` assumptions).

## 5. Open questions

1. When will Community Dragon or the patcher CDN publish Set 19 gameplay data? Phase B depends on it.
2. Does `ddragon.leagueoflegends.com/cdn/19.1.x/` appear with the new `version` format and the full file set (including anything not present in `16.23.1`)? Re-check on release.
3. Augment tier: no field in Data Dragon and the id carries no tier hint (`getAugmentTier` falls back to Gold for everything). Sources: Community Dragon, game files, or hand-maintained list.
4. ~~Multi-slot units?~~ Answered by third-party data (Blitz, see 3.1): Baron Nashor takes 2 team slots. Whether any unit also counts extra toward a trait (the Elder Dragon pattern) is still unknown.
5. `character_id` and trait `name`/id format in Set 19 `tft-match-v1` responses. Needs one real match with a personal key.
6. Whether unique traits can be identified reliably by id suffix, given `_UniqueTrait`, `_IndieTrait`, `_RisingStarTrait`, `_SuperstarTrait` observed on Seraphine alone.

## 6. Order of work

1. Add the shared set constant and rename `set18*` in `seed.ts` (no behavior change for Set 18). Run lint.
2. Description cleaner for the new markup, with a check against real Set 19 strings (`<rules>…</>`, `<img id=…/>`, `\r\n`).
3. Data Dragon seeding (Phase A) into `TFTSet19`, then `sets:setActive`. Verify counts: 94 champions (unique by key), 50 traits, 345 augments, no empty `iconPath` where Data Dragon provides an image, locked champions equal the 32 keys of `tft-unlockable.json`.
4. UI pass on `/roll` (works with cost and icons only), `/` and `/builder` (empty trait lists until Phase B: show a clear "no data yet" state instead of silently scoring zero).
5. Phase B seeding from Community Dragon or game files as soon as they exist, then optimizer and role-scoring checks.
6. 3D models when the wad exists.
7. Update `CLAUDE.md` and this file.

## 7. Verification

### Optimizer benchmark

`npm run benchmark:set19` runs the deployed optimizer on the configured Convex dev cloud, without deploying, changing data, or calling Riot. Deploy optimizer edits to dev before measuring them. Use `npm run benchmark:set19 -- --golden-only` to omit the live reference sources, or add `--json` to compare reports.

The fixed references are the two level-8 Pyke boards from optimizer feedback. The live run adds up to four eligible edited public CMS guides and four representative lineups from the latest unexpired VN Meta `7d/all` snapshot. Keep the sources separate when comparing scores. Riot lineups are matched by slot count as a proxy for level and do not replay their stars, equipment, or Collab selections; a miss is not a strength verdict.

`exact` measures whether the search returned the exact board; `topK` measures its placement in the top 10. Each reference is also scored with all its units forced. `rank if inserted` estimates where a missed board would land among the results (an interval on ties). A missed board that would be top 10 even at the end of the tie is a search-coverage signal. Missing CMS/snapshot data and heuristic misses do not fail the benchmark; invalid forced references and failed rule probes do.

Set 19 optimizer points are strategy scores, not predicted strength. Wide favors activating more non-unique traits; Deep gives larger bonuses for reaching subsequent breakpoints. The highest-scoring results come first; lower slots also surface different roster cores rather than only one-unit variants. Emblems must fit real holders before advancing a breakpoint. The breakdown separates trait credit, estimated role balance, champion tier, selected stars, and level-based shop-access penalties.

In the Emblems tab, set each selected emblem type to Normal, High, or Focus. Higher priority favors boards that equip that emblem and reach more breakpoints for its trait; multiple types can be prioritized together. It does not force a trait to activate, and changing priority never changes the number of emblem copies.

With VN Meta access, Wide and Deep also use the latest `24h/all` sample. Similar rosters with the same estimated slot count and active core traits receive up to ±8 points based on the archetype's average placement, shrunk toward 4.5; popularity is not a bonus. A strong observed lineup can enter the candidate set only if it meets the requested inputs and Set 19 rules. The sample is rolling, not patch-pinned, and observes final boards, not a controlled strength or win-rate test. Private VN Meta requires CMS access; expired or small samples and Smeech searches use the normal score. The benchmark switches this scoring off for its baseline and shows `24h meta Δ` separately as an in-sample audit.

- Seed: run against a dev Convex deployment, compare counts above, spot-check Akali x2, an emblem, a unique-trait champion, an augment with `\r\n`.
- Images: load `/roll` and `/builder`, confirm no 404 in the network tab for champion, trait, item, augment icons.
- Text: render a trait tooltip and an augment with `<rules>`; confirm no tag or rules text leaks.
- Regression: `npm run lint` and `npm run build` pass with zero warnings; Set 18 data still queryable with `setKey: "TFTSet18"`.
