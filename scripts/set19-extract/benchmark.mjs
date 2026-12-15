import { spawn } from 'node:child_process'
import { openSync, closeSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { getChampionSlotCost, SMEECH_UNLOCK } from '../../convex/gameRules.ts'
import { createOptimizerMetaPrior } from '../../convex/optimizerMeta.ts'
import { assessReference, boardKey } from './benchmarkMetrics.mjs'

const SET = 'TFTSet19'
const TOP_K = 10
const SAMPLE_LIMIT = 4
const MODES = ['wide', 'deep']
const GOLDEN = [
  { id: 'pyke-rock', level: 8, keys: ['DA_Alistar19', 'DA_Aurora19', 'DA_Bard19', 'DA_Galio19', 'DA_Locke19', 'DA_Mel19', 'DA_Pyke19', 'DA_Swain19'] },
  { id: 'pyke-bodyguard', level: 8, keys: ['DA_Alistar19', 'DA_Aurora19', 'DA_Locke19', 'DA_Mel19', 'DA_Pyke19', 'DA_Jax19', 'DA_Leona19', 'DA_Alune19'] },
]
const root = fileURLToPath(new URL('../../', import.meta.url))

async function withConvex(run) {
  const dir = await mkdtemp(join(tmpdir(), 'set19-benchmark-'))
  let nextId = 0
  // Convex CLI can exit before a large piped stdout is flushed; direct output to a file.
  async function cli(...args) {
    const path = join(dir, `${nextId++}.json`)
    const fd = openSync(path, 'w')
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [join(root, 'node_modules/convex/bin/main.js'), ...args], {
          cwd: root, stdio: ['ignore', fd, 'inherit'], timeout: 45_000,
        })
        child.on('error', reject)
        child.on('close', (code, signal) => code === 0 ? resolve() : reject(new Error(`Convex ${args[0]} failed (${signal ?? code}).`)))
      })
    } finally {
      closeSync(fd)
    }
    const stdout = await readFile(path, 'utf8')
    // `convex data` for an empty table only prints its notice to stderr.
    if (!stdout.trim() && args[0] === 'data') return []
    return JSON.parse(stdout)
  }
  try {
    return await run({
      call: (name, args = {}) => cli('run', name, JSON.stringify(args)),
      snapshots: () => cli('data', 'vnMetaSnapshots', '--format', 'jsonArray', '--limit', '32'),
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function benchmark({ call, snapshots }, goldenOnly) {
  const [set, catalog, collabs, cms, snapshotsFound] = await Promise.all([
    call('sets:getActive'),
    call('queries:getActiveSetData', { include: ['champions', 'traits', 'items'] }),
    call('content:list', { kind: 'collab', setKey: SET }),
    goldenOnly ? [] : call('content:list', { kind: 'comp', setKey: SET }),
    goldenOnly ? [] : snapshots(),
  ])
  if (set?.setKey !== SET || catalog.setKey !== SET) throw new Error(`Run this against an active ${SET} deployment.`)
  const roster = new Map(catalog.champions.filter(c => c.key).map(c => [c.key.toLowerCase(), c]))
  const resolve = (key) => roster.get(key.toLowerCase())
  const boardSlots = champions => champions.reduce((slots, c) => slots + getChampionSlotCost(c), 0)
  const referenceBoard = (keys, level, allowSevenCost = false) => {
    const champions = keys.map(resolve)
    if (champions.some(c => !c || (!allowSevenCost && c.cost === 7) || (c.unlock?.level ?? 0) > level) ||
        new Set(champions).size !== champions.length || boardSlots(champions) !== level) return null
    return champions
  }
  // Snapshots are operator-only CLI reads, never exposed from the benchmark over an API.
  const now = Date.now()
  const latestSnapshot = (window) => snapshotsFound.filter(s => s.setKey === SET && s.window === window && s.cohort === 'all' && s.expiresAt > now)
    .sort((a, b) => b.generatedAt - a.generatedAt)[0]
  const snapshot = latestSnapshot('7d')
  const metaWindow = latestSnapshot('24h')
  const priors = new Map()
  const auditMeta = (slots, { champions, activeTraits }) => {
    if (!metaWindow) return null
    if (!priors.has(slots)) priors.set(slots, createOptimizerMetaPrior(metaWindow, SET, slots, catalog.champions, catalog.traits, now))
    return priors.get(slots)?.score(new Set(champions.map(c => c.key)), Object.fromEntries(activeTraits.map(t => [t.key, t.count]))) ?? null
  }
  const selected = GOLDEN.map(row => {
    if (!referenceBoard(row.keys, row.level)) throw new Error(`Invalid golden reference: ${row.id}`)
    return { ...row, source: 'golden' }
  })
  const cmsEdited = cms.filter(row => row.edited)
  const fromCms = cmsEdited.filter(row => row.level >= 7 && referenceBoard(row.keys, row.level))
    .sort((a, b) => a.key.localeCompare(b.key)).slice(0, SAMPLE_LIMIT)
  for (const row of fromCms) selected.push({ id: row.key, source: 'cms', level: row.level, keys: row.keys })
  const seen = new Set()
  for (const row of snapshot?.comps ?? []) {
    if (!row.lineup || row.lineup.some(key => !resolve(key))) continue
    // Riot snapshots retain the lineup, not the player's level, stars, or chosen Collab.
    const level = boardSlots(row.lineup.map(resolve))
    if (level < 7 || level > 10 || !referenceBoard(row.lineup, level)) continue
    const key = boardKey(row.lineup)
    if (seen.has(key)) continue
    seen.add(key)
    selected.push({ id: row.id, source: 'vn-meta', level, keys: row.lineup, archetypeGames: row.games })
    if (seen.size === SAMPLE_LIMIT) break
  }

  const cache = new Map()
  function search(level, mode, { include = [], block = [], ...rest } = {}) {
    const input = {
      teamSize: level, mode, emblemIds: [], metaScoring: false, ...rest,
      mustHaveChampIds: include.map(key => resolve(key)._id),
      blockedChampIds: block.map(key => resolve(key)._id),
    }
    const cacheKey = JSON.stringify(input)
    if (!cache.has(cacheKey)) cache.set(cacheKey, call('optimizer:suggestTeams', input))
    return cache.get(cacheKey)
  }

  const references = []
  for (const row of selected) {
    const keys = row.keys.map(key => resolve(key).key)
    for (const mode of MODES) {
      const [boards, forced] = await Promise.all([search(row.level, mode), search(row.level, mode, { include: keys })])
      const reference = forced[0]
      if (forced.length !== 1 || reference.slots !== row.level || !Number.isFinite(reference.score) ||
          boardKey(reference.champions.map(c => c.key)) !== boardKey(keys)) {
        throw new Error(`Could not score exact reference ${row.id} / ${mode}.`)
      }
      const candidates = boards.filter(b => b.slots === row.level).map(b => ({ score: b.score, keys: b.champions.map(c => c.key) }))
      references.push({ ...row, keys, mode, returned: candidates.length, partial: boards.length - candidates.length,
        metaAudit: auditMeta(row.level, reference),
        ...assessReference(keys, candidates, reference.score, TOP_K) })
    }
  }

  const collab = collabs.find(row => row.key === 'group-3')
  const kdaEmblem = catalog.items.find(item => item.key === 'DA_KDA19_Emblem')
  if (!collab || !kdaEmblem) throw new Error('Missing Collab 3 or K/DA Emblem fixture data.')
  const probes = []
  async function probe(id, level, input, valid, requireBoard = true) {
    const boards = await search(level, 'wide', input)
    const forced = new Set(input.include ?? [])
    const blocked = new Set(input.block ?? [])
    const invalid = boards.filter(board => {
      const keys = new Set(board.champions.map(c => c.key))
      return boardSlots(board.champions) !== level || board.slots !== level || keys.size !== board.champions.length ||
        [...forced].some(key => !keys.has(key)) || board.champions.some(c => blocked.has(c.key) ||
        (!forced.has(c.key) && (c.cost === 7 || (c.unlock?.level ?? 0) > level))) || (valid && !valid(board))
    }).length
    probes.push({ id, level, boards: boards.length, invalid, status: invalid || (requireBoard && !boards.length) ? 'fail' : boards.length ? 'pass' : 'no-solution-found' })
  }
  await probe('lv7-pyke-include-galio-block', 7, { include: ['DA_Pyke19'], block: ['DA_Galio19'] })
  await probe('lv9-baron-collab-kda', 9, {
    include: ['DA_BaronNashor19', 'DA_19_Ahri', 'DA_Elise19', 'DA_Karthus19'], collabPresetKey: collab.key,
    emblemIds: [kdaEmblem.key], championStars: { DA_19_Ahri: 3 },
  }, board => board.activeTraits.some(t => t.key === 'DA_KDA19' && t.count >= 4) &&
    board.activeTraits.some(t => t.key === 'DA_Collab19' && t.count >= 3))
  await probe('lv9-smeech', SMEECH_UNLOCK.level, { unlockSmeech: true, collabPresetKey: collab.key },
    board => board.activeTraits.filter(t => !t.unique && t.tier > 0).length >= SMEECH_UNLOCK.activeTraits, false)

  const coverage = []
  for (const source of ['golden', 'cms', 'vn-meta']) {
    for (const mode of MODES) {
      const rows = references.filter(row => row.source === source && row.mode === mode)
      if (!rows.length) continue
      coverage.push({ source, mode, tested: rows.length,
        exact: rows.filter(row => row.exactRank !== null).length,
        topK: rows.filter(row => row.exactTopK).length,
        missedWouldTopK: rows.filter(row => row.ifInserted && row.ifInserted[1] <= TOP_K).length })
    }
  }
  return { set: set.setKey, patch: set.patch ?? null, seededAt: set.seededAt ?? null, topK: TOP_K, goldenOnly,
    cms: { edited: cmsEdited.length, used: fromCms.length },
    vnMeta: snapshot ? { generatedAt: snapshot.generatedAt, window: snapshot.window, cohort: snapshot.cohort,
      matches: snapshot.matches, boards: snapshot.boards, used: seen.size } : null,
    metaAuditWindow: metaWindow ? { generatedAt: metaWindow.generatedAt, matches: metaWindow.matches } : null,
    coverage, references, probes }
}

function display(report) {
  console.log(`${report.set} · patch ${report.patch ?? 'unknown'} · top ${report.topK}`)
  if (!report.goldenOnly) {
    console.log(`CMS: ${report.cms.used} usable / ${report.cms.edited} edited public guides selected (cap ${SAMPLE_LIMIT}).`)
    const meta = report.vnMeta
    console.log(meta ? `VN Meta: ${meta.used} lineups from ${meta.matches} matches (${new Date(meta.generatedAt).toISOString()}, 7d/all; level inferred from slots).` : 'VN Meta: no current Set 19 7d/all snapshot.')
  }
  console.table(report.coverage)
  console.table(report.references.map(row => ({
    source: row.source, reference: row.id, level: row.level, mode: row.mode, full: row.returned, partial: row.partial,
    rank: row.exactRank ?? 'miss', top10: row.exactTopK ? 'yes' : 'no',
    closest: `${row.bestOverlap.shared}/${row.bestOverlap.total}`,
    scores: `${row.referenceScore} / ${row.bestScore ?? '—'}`,
    'rank if inserted': row.ifInserted?.join('–') ?? '—',
    '24h meta Δ (audit)': row.metaAudit?.points ?? '—',
  })))
  console.table(report.probes)
  console.log('Scores: forced reference / top search result, meta scoring disabled for both. The separate 24h audit is descriptive, not held-out validation.')
}

const { values } = parseArgs({ options: { json: { type: 'boolean' }, 'golden-only': { type: 'boolean' } } })
try {
  const report = await withConvex(conn => benchmark(conn, values['golden-only'] ?? false))
  if (values.json) console.log(JSON.stringify(report, null, 2))
  else display(report)
  if (report.probes.some(row => row.status === 'fail')) process.exitCode = 1
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
