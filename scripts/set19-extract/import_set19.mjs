import { readFile, writeFile, rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';

const run = promisify(execFile);

const SET_KEY = 'TFTSet19';
const CDN = 'https://ddragon.leagueoflegends.com/cdn';
const CATALOGS = {
  champions: 'tft-champion', traits: 'tft-trait', items: 'tft-item',
  augments: 'tft-augments', unlocks: 'tft-unlockable',
};
const ITEM_TYPES = {
  Component: 'component', Craftable: 'normal', CraftableEmblem: 'emblem',
  ElusiveEmblem: 'emblem', Radiant: 'radiant', Artifact: 'artifact',
  Consumable: 'consumable', Other: 'other',
};

// These tiers need a quest augment, not just the corresponding number of units or stars.
const QUEST_ONLY_BREAKPOINT = { DA_KDA19: 21, DA_IonicSpark19: 10 };

function readLocalTarget() {
  const url = new URL(process.env.CONVEX_SELF_HOSTED_URL ?? '');
  const adminKey = process.env.CONVEX_SELF_HOSTED_ADMIN_KEY;
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash || !adminKey) {
    throw new Error('--apply requires a local Convex HTTP URL and admin key (CONVEX_SELF_HOSTED_URL / CONVEX_SELF_HOSTED_ADMIN_KEY)');
  }
  return { url: url.origin, adminKey };
}

/**
 * Applies the payload to a cloud dev deployment via `npx convex run`, so the CLI's own login
 * session handles auth (no admin key needed, and no payload-as-argv size limit): writes the
 * payload as a bundled JSON data file plus a throwaway internalAction that forwards it to
 * `mutations/seed:insertAll`, runs it with `--push`, then removes both temp files.
 * `dir` must be a Convex project directory already configured (`.env.local`) for that deployment.
 */
async function applyCloud(dir, payload, refreshing) {
  const convexDir = join(dir, 'convex');
  const dataFile = join(convexDir, '_set19SeedData.generated.json');
  const runnerFile = join(convexDir, '_set19SeedRunner.ts');
  await writeFile(dataFile, JSON.stringify(payload));
  await writeFile(runnerFile, [
    "import { internalAction } from './_generated/server';",
    "import { internal, api } from './_generated/api';",
    "import { v } from 'convex/values';",
    "import data from './_set19SeedData.generated.json';",
    '',
    'export const run = internalAction({',
    '  args: { archivedOnly: v.boolean() },',
    '  returns: v.any(),',
    '  handler: async (ctx, { archivedOnly }) => {',
    '    if (!archivedOnly) {',
    '      const active = await ctx.runQuery(api.sets.getActive, {});',
    '      if (active?.setKey !== (data as any).setKey) throw new Error("--refresh-active requires Set 19 to be active");',
    '    }',
    '    return ctx.runMutation(internal.mutations.seed.insertAll, { ...(data as any), archivedOnly });',
    '  },',
    '});',
    '',
  ].join('\n'));
  try {
    const { stdout } = await run('npx', [
      'convex', 'run', '_set19SeedRunner:run', JSON.stringify({ archivedOnly: !refreshing }), '--push', '--typecheck', 'disable',
    ], { cwd: dir });
    return stdout;
  } finally {
    await rm(dataFile, { force: true });
    await rm(runnerFile, { force: true });
  }
}

function indexRows(snapshot, table) {
  const rows = snapshot[table];
  if (!Array.isArray(rows) || !rows.length || rows.length !== snapshot.meta.counts[table]) {
    throw new Error(`${table}: snapshot count does not match metadata or is empty`);
  }
  const byKey = new Map();
  for (const row of rows) {
    if (!row?.key?.trim() || !row?.name?.trim() || byKey.has(row.key)) {
      throw new Error(`${table}: missing name/key or duplicate key ${row?.key}`);
    }
    byKey.set(row.key, row);
  }
  return byKey;
}

function imagePath(base, image, field = 'full') {
  if (!image?.[field] || !image.group) return undefined;
  return `${base}/img/${encodeURIComponent(image.group)}/${encodeURIComponent(image[field])}`;
}

function plainText(text) {
  return text?.replace(/<br\s*\/?>/gi, '\n')
    .replace(/%i:scaleAD%%i:scaleAP%/gi, 'AD/AP')
    .replace(/%i:scale(\w+)%/gi, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .trim() || undefined;
}

function buildPayload(snapshot, catalogs, base) {
  const roster = indexRows(snapshot, 'champions');
  const traitIndex = indexRows(snapshot, 'traits');
  const itemIndex = indexRows(snapshot, 'items');
  const augmentIndex = indexRows(snapshot, 'augments');
  if (Object.keys(catalogs.champions).length !== roster.size) {
    throw new Error('Snapshot roster size does not match its pinned Data Dragon release');
  }

  const champions = Array.from(roster.values(), (row) => {
    const { key, name, cost, stats, isLocked } = row;
    const official = catalogs.champions[key];
    if (!official || official.cost !== cost || official.name !== name || isLocked !== Object.hasOwn(catalogs.unlocks, key)) {
      throw new Error(`${key}: id, cost, name or unlock flag does not match Data Dragon`);
    }
    const officialUnlock = catalogs.unlocks[key];
    if (!row.traits.length || new Set(row.traits.map((trait) => trait.id)).size !== row.traits.length) {
      throw new Error(`${key}: empty or duplicate traits`);
    }
    for (const { id, name: traitName, amount } of row.traits) {
      const trait = traitIndex.get(id);
      if (trait?.name !== traitName || !trait.members.includes(key) || !Number.isInteger(amount) || amount < 1) {
        throw new Error(`${key}: invalid trait mapping ${id}`);
      }
    }
    return {
      key, name, cost, stats, isLocked, traits: row.traits,
      unlock: officialUnlock && {
        level: officialUnlock.requiredPlayerLevel || undefined,
        conditions: officialUnlock.conditions.map(({ description }) => plainText(description)).filter(Boolean),
      },
      iconPath: imagePath(base, official.image, 'icon'),
      ability: { name: row.ability.name, desc: row.ability.description },
    };
  });
  const traits = Array.from(traitIndex.values(), (row) => {
    const { key, name, description, breakpoints, members } = row;
    const official = catalogs.traits[key];
    if (official?.name !== name || members.some((member) => !roster.get(member)?.traits.some((trait) => trait.id === key))) {
      throw new Error(`${key}: invalid trait or member mapping`);
    }
    if (breakpoints.some((min, i) => !Number.isInteger(min) || min < 1 || (i > 0 && min <= breakpoints[i - 1]))) {
      throw new Error(`${key}: breakpoints must be positive, increasing integers`);
    }
    // Collab's members vary per game; one member in this snapshot does not make it a solo trait.
    const unique = key === 'DA_Collab19' ? false : row.unique ?? undefined;
    const thresholds = unique && breakpoints.length === 0 ? [1] : breakpoints;
    return {
      key, name, description, unique,
      iconPath: imagePath(base, official.image),
      effects: thresholds.filter((min) => min !== QUEST_ONLY_BREAKPOINT[key]).map((min_units) => ({ min_units })),
    };
  });
  const items = Array.from(itemIndex.values(), (row) => {
    const { key, name, recipe, tags } = row;
    const itemType = ITEM_TYPES[tags[0]];
    if (tags.length !== 1 || !Object.hasOwn(ITEM_TYPES, tags[0]) ||
        (recipe.length !== 0 && (recipe.length !== 2 || recipe.some((part) => !itemIndex.get(part)?.tags.includes('Component'))))) {
      throw new Error(`${key}: invalid item category or recipe`);
    }
    return {
      key, name, nameId: key, itemType,
      isComponent: itemType === 'component', isEmblem: itemType === 'emblem',
      composition: recipe.length ? recipe : undefined,
      iconPath: imagePath(base, catalogs.items[key]?.image),
      desc: [plainText(row.statLine), plainText(row.description)].filter(Boolean).join('\n') || undefined,
    };
  });
  const augments = Array.from(augmentIndex.values(), ({ key, name, tier, description }) => {
    if (![1, 2, 3].includes(tier)) throw new Error(`${key}: invalid augment tier ${tier}`);
    return { key, name, tier, desc: plainText(description), iconPath: imagePath(base, catalogs.augments[key]?.image) };
  });
  return {
    setKey: SET_KEY,
    meta: { name: 'Prismatic Tour', source: `tactics.tools snapshot; Riot Data Dragon ${snapshot.meta.ddragonVersion}`, dataLevel: 'partial' },
    champions, traits, items, augments,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      snapshot: { type: 'string' }, apply: { type: 'boolean' }, 'refresh-active': { type: 'boolean' },
      'cloud-dir': { type: 'string' },
    },
  });
  if (values.apply && values['cloud-dir']) throw new Error('--apply and --cloud-dir are mutually exclusive');
  if (values['refresh-active'] && !values.apply && !values['cloud-dir']) {
    throw new Error('--refresh-active requires --apply or --cloud-dir');
  }
  const target = values.apply ? readLocalTarget() : undefined;
  const input = values.snapshot ?? new URL('./set19-tft-tools.json', import.meta.url);
  const snapshot = JSON.parse(await readFile(input, 'utf8'));
  const version = snapshot.meta?.ddragonVersion;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('Snapshot must specify a pinned Data Dragon version');
  }
  const base = `${CDN}/${version}`;
  const catalogs = Object.fromEntries(await Promise.all(Object.entries(CATALOGS).map(async ([table, name]) => {
    const response = await fetch(`${base}/data/en_US/${name}.json`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${name}: Data Dragon ${version} returned HTTP ${response.status}`);
    return [table, (await response.json()).data];
  })));
  const payload = buildPayload(snapshot, catalogs, base);
  const counts = Object.fromEntries(['champions', 'traits', 'items', 'augments'].map((table) => [table, payload[table].length]));
  const refreshing = values['refresh-active'] === true;
  if (values['cloud-dir']) {
    const result = await applyCloud(values['cloud-dir'], payload, refreshing);
    console.log(`Imported ${refreshing ? 'active' : 'archived'} Set 19 snapshot.`, counts, result);
    return;
  }
  if (!target) {
    console.log('Validated Set 19 snapshot; no database writes.', counts);
    return;
  }
  const client = new ConvexHttpClient(target.url);
  client.setAdminAuth(target.adminKey);
  const active = await client.query(makeFunctionReference('sets:getActive'), {});
  if (refreshing && active?.setKey !== SET_KEY) throw new Error('--refresh-active requires Set 19 to be active');
  const result = await client.function(makeFunctionReference('mutations/seed:insertAll'), undefined, {
    ...payload, archivedOnly: !refreshing,
  });
  console.log(`Imported ${refreshing ? 'active' : 'archived'} Set 19 snapshot.`, counts, result);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
