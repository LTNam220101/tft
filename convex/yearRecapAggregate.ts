import { createCatalogIndex } from './riotPlayer.ts'
import type { MatchCatalog } from './riotPlayer'
import type { RecapMatch, RecapSummary } from './yearRecapModel'

type Usage = { id: string; setKey: string | null; games: number; placement: number; threeStars: number }
type Comp = { ids: Array<string>; setKey: string | null; games: number; placement: number }
type Unit = RecapMatch['units'][number]
type AssetKind = 'units' | 'traits' | 'items'
type ResolveAsset = (setKey: string | null, id: string, kind: AssetKind) => { id: string; name?: string; iconPath?: string }
type Loadouts = NonNullable<RecapMatch['details']>['loadouts']
type CarryUnit = { id: string; setKey: string | null }
type CarryBuild = CarryUnit & { itemIds: Array<string> }
type PreparedCarry = { units: Map<string, CarryUnit>; builds: Map<string, CarryBuild> }
type Performance = { games: number; placement: number; topFour: number }
type Board = {
    units: Map<string, Unit>
    threeStars: Set<string>
    traits: Set<string>
    trio: Array<string> | null
    carry: PreparedCarry | null
}
type ScopeAccumulator = {
    add: (match: RecapMatch, month: number, day: string, board: Board) => void
    finish: (asset: ResolveAsset) => RecapSummary
}

function tally<TKey>(counts: Map<TKey, number>, key: TKey) {
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    return count
}

function recordUsage(counts: Map<string, Usage>, id: string, setKey: string | null, placement: number, threeStar = false) {
    const key = JSON.stringify([setKey, id])
    let row = counts.get(key)
    if (!row) {
        row = { id, setKey, games: 0, placement: 0, threeStars: 0 }
        counts.set(key, row)
    }
    row.games++
    row.placement += placement
    if (threeStar) row.threeStars++
}

function priority(a: Unit, b: Unit) {
    return b.equipped - a.equipped || b.tier - a.tier || a.id.localeCompare(b.id)
}

function favor<T extends { games: number; placement: number }>(a: T, b: T) {
    return b.games - a.games || a.placement / a.games - b.placement / b.games
}

function breakdown<TKey>(counts: Map<TKey, number>) {
    return [...counts].sort(([a, aGames], [b, bGames]) => bGames - aGames || String(a).localeCompare(String(b)))
}

function prepareCarry(loadouts: Loadouts | undefined, setKey: string | null): PreparedCarry | null {
    if (!loadouts?.length) return null
    const units = new Map<string, CarryUnit>(), builds = new Map<string, CarryBuild>()
    for (const { id, itemIds } of loadouts) {
        const unitKey = JSON.stringify([setKey, id])
        if (!units.has(unitKey)) units.set(unitKey, { id, setKey })
        const sortedItems = [...itemIds].sort()
        const buildKey = JSON.stringify([setKey, id, ...sortedItems])
        if (!builds.has(buildKey)) builds.set(buildKey, { id, setKey, itemIds: sortedItems })
    }
    return { units, builds }
}

function recordCarries<T>(counts: Map<string, T & Performance>, entries: Map<string, T>, placement: number) {
    for (const [key, entry] of entries) {
        let row = counts.get(key)
        if (!row) {
            row = { ...entry, games: 0, placement: 0, topFour: 0 }
            counts.set(key, row)
        }
        row.games++
        row.placement += placement
        if (placement <= 4) row.topFour++
    }
}

function topCarries<T extends Performance, TAssetFields extends object>(counts: Map<string, T>, format: (row: T) => TAssetFields) {
    const ranked = [...counts].sort(([aKey, a], [bKey, b]) => favor(a, b) || (aKey < bKey ? -1 : aKey > bKey ? 1 : 0))
    return ranked.slice(0, 5).map(([, row]) => ({
        ...format(row), games: row.games, avgPlacement: row.placement / row.games, topFour: row.topFour,
    }))
}

function createDetailsAccumulator() {
    let gamesWithBoards = 0, goldGames = 0, goldTotal = 0, goldMax = 0
    const units = new Map<string, CarryUnit & Performance>(), builds = new Map<string, CarryBuild & Performance>()
    const levels = new Map<number, number>(), rounds = new Map<number, number>()
    return {
        add({ details, placement }: RecapMatch, carry: Board['carry']) {
            if (!details) return
            if (details.loadouts !== null) gamesWithBoards++
            if (carry) {
                recordCarries(units, carry.units, placement)
                recordCarries(builds, carry.builds, placement)
            }
            if (details.level !== null) tally(levels, details.level)
            if (placement > 1) {
                if (details.lastRound !== null) tally(rounds, details.lastRound)
                if (details.goldLeft !== null) {
                    goldGames++
                    goldTotal += details.goldLeft
                    goldMax = Math.max(goldMax, details.goldLeft)
                }
            }
        },
        finish(asset: ResolveAsset): Pick<RecapSummary, 'carry' | 'endgame'> {
            return {
                ...(gamesWithBoards > 0 && { carry: {
                    gamesWithBoards,
                    units: topCarries(units, ({ id, setKey }) => ({
                        ...asset(setKey, id, 'units'), setKey,
                    })),
                    builds: topCarries(builds, ({ id, setKey, itemIds }) => ({
                        unit: asset(setKey, id, 'units'), items: itemIds.map(itemId => asset(setKey, itemId, 'items')), setKey,
                    })),
                } }),
                ...((levels.size > 0 || rounds.size > 0 || goldGames > 0) && { endgame: {
                    levels: [...levels].sort(([a], [b]) => a - b).map(([level, games]) => ({ level, games })),
                    eliminationRounds: [...rounds].sort(([a, aGames], [b, bGames]) => bGames - aGames || a - b)
                        .map(([round, games]) => ({ round, games })),
                    goldOnLoss: goldGames > 0 ? { games: goldGames, total: goldTotal, max: goldMax } : null,
                } }),
            }
        },
    }
}

function createScopeAccumulator(): ScopeAccumulator {
    let games = 0, durationSeconds = 0, timedGames = 0, wins = 0, topFour = 0, placementTotal = 0
    let winStreak = 0, bottomFourStreak = 0, consecutiveWins = 0, consecutiveBottomFours = 0
    let firstGameAt: number | null = null, lastGameAt: number | null = null
    let busiestDay: RecapSummary['busiestDay'] = null
    let fastestWin: RecapSummary['fastestWin'] = null
    let mostDamage: RecapSummary['mostDamage'] = null
    const placements = Array<number>(8).fill(0), months = Array<number>(12).fill(0)
    const days = new Map<string, number>(), queues = new Map<number | null, number>(), sets = new Map<string | null, number>()
    const patches = new Map<string | null, number>()
    const units = new Map<string, Usage>(), traits = new Map<string, Usage>(), items = new Map<string, Usage>()
    const comps = new Map<string, Comp>()
    const details = createDetailsAccumulator()

    return {
        add(match, month, day, board) {
            const { at, seconds, placement, setKey, damage } = match
            games++
            placements[placement - 1]++
            placementTotal += placement
            if (placement <= 4) topFour++
            if (placement === 1) {
                wins++
                if (match.winSeconds !== null && (fastestWin === null || match.winSeconds < fastestWin.seconds)) {
                    fastestWin = { at, seconds: match.winSeconds }
                }
            }
            if (seconds !== null) {
                durationSeconds += seconds
                timedGames++
            }
            if (damage !== null && (mostDamage === null || damage > mostDamage.damage)) mostDamage = { at, damage, placement }
            consecutiveWins = placement === 1 ? consecutiveWins + 1 : 0
            consecutiveBottomFours = placement > 4 ? consecutiveBottomFours + 1 : 0
            winStreak = Math.max(winStreak, consecutiveWins)
            bottomFourStreak = Math.max(bottomFourStreak, consecutiveBottomFours)
            firstGameAt ??= at
            lastGameAt = at
            months[month]++
            const dailyGames = tally(days, day)
            if (!busiestDay || dailyGames > busiestDay.games || (dailyGames === busiestDay.games && day < busiestDay.date)) {
                busiestDay = { date: day, games: dailyGames }
            }
            tally(queues, match.queueId)
            tally(sets, setKey)
            tally(patches, match.patch)

            for (const id of board.units.keys()) recordUsage(units, id, setKey, placement, board.threeStars.has(id))
            for (const id of board.traits) recordUsage(traits, id, setKey, placement)
            for (const id of match.items) recordUsage(items, id, setKey, placement)
            details.add(match, board.carry)
            if (!board.trio) return
            const key = JSON.stringify([setKey, ...board.trio])
            let comp = comps.get(key)
            if (!comp) {
                comp = { ids: board.trio, setKey, games: 0, placement: 0 }
                comps.set(key, comp)
            }
            comp.games++
            comp.placement += placement
        },
        finish(asset) {
            function favorites(counts: Map<string, Usage>, kind: AssetKind) {
                return [...counts.values()].sort((a, b) => favor(a, b) || a.id.localeCompare(b.id)).slice(0, 5)
                    .map(({ id, setKey, games: count, placement, threeStars }) => ({
                        ...asset(setKey, id, kind), setKey, games: count, avgPlacement: placement / count,
                        ...(kind === 'units' && { threeStars }),
                    }))
            }
            function formatComp(comp: Comp | null) {
                return comp && {
                    setKey: comp.setKey, units: comp.ids.map(id => asset(comp.setKey, id, 'units')),
                    games: comp.games, avgPlacement: comp.placement / comp.games,
                }
            }
            let signature: Comp | null = null, best: Comp | null = null
            for (const comp of comps.values()) {
                if (!signature || favor(comp, signature) < 0) signature = comp
                if (comp.games >= 3 && (!best || comp.placement / comp.games < best.placement / best.games ||
                    (comp.placement / comp.games === best.placement / best.games && comp.games > best.games))) best = comp
            }
            return {
                games, durationSeconds, timedGames, wins, topFour, placementTotal, placements, months,
                activeDays: days.size, busiestDay, firstGameAt, lastGameAt, winStreak, bottomFourStreak, fastestWin, mostDamage,
                queues: breakdown(queues).map(([queueId, count]) => ({ queueId, games: count })),
                sets: breakdown(sets).map(([setKey, count]) => ({ setKey, games: count })),
                patches: breakdown(patches).map(([patch, count]) => ({ patch, games: count })),
                units: favorites(units, 'units'), traits: favorites(traits, 'traits'), items: favorites(items, 'items'),
                signatureComp: formatComp(signature), bestComp: formatComp(best),
                ...details.finish(asset),
            }
        },
    }
}

// The caller streams unique matches in ascending game time. Prepare each board once for both scopes.
export function createRecapAccumulator() {
    const year = createScopeAccumulator()
    const sets = new Map<string | null, ScopeAccumulator>()
    return {
        add(match: RecapMatch) {
            let set = sets.get(match.setKey)
            if (!set) {
                set = createScopeAccumulator()
                sets.set(match.setKey, set)
            }

            const units = new Map<string, Unit>()
            const threeStars = new Set<string>()
            for (const unit of match.units) {
                const current = units.get(unit.id)
                if (!current || priority(unit, current) < 0) units.set(unit.id, unit)
                if (unit.tier >= 3) threeStars.add(unit.id)
            }
            const equipped = [...units.values()].filter(unit => unit.equipped > 0)
            const trio = equipped.length < 3 ? null : equipped.sort(priority).slice(0, 3).map(unit => unit.id).sort()
            const carry = prepareCarry(match.details?.loadouts, match.setKey)
            const board: Board = { units, threeStars, traits: new Set(match.traits), trio, carry }
            const date = new Date(match.at)
            const month = date.getUTCMonth(), day = date.toISOString().slice(0, 10)
            year.add(match, month, day, board)
            set.add(match, month, day, board)
        },
        catalogKeys() {
            return [...sets.keys()].filter(key => key !== null)
        },
        finish(catalogs: Array<MatchCatalog>) {
            const index = new Map(catalogs.map(catalog => [catalog.setKey, createCatalogIndex(catalog)]))
            const asset: ResolveAsset = (setKey, id, kind) => {
                const catalog = setKey === null ? undefined : index.get(setKey)
                const row = kind === 'units' ? catalog?.champions.get(id) : kind === 'traits' ? catalog?.traits.get(id) : catalog?.getItem(id)
                return { id, ...(row?.name && { name: row.name }), ...(row?.iconPath && { iconPath: row.iconPath }) }
            }
            const bySet = [...sets].sort(([a], [b]) => a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'en', { numeric: true }))
                .map(([setKey, set]) => ({ setKey, summary: set.finish(asset) }))
            return { summary: year.finish(asset), bySet }
        },
    }
}
