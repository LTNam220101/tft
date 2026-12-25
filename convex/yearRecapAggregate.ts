import { createCatalogIndex } from './riotPlayer.ts'
import { RECAP_RANKED_WINDOW, RECAP_SESSION_GAP_MINUTES } from './yearRecapModel.ts'
import type { MatchCatalog } from './riotPlayer'
import type { RecapMatch, RecapSummary } from './yearRecapModel'

type Performance = { games: number; placement: number; topFour: number }
type Results = Performance & { wins: number }
type Usage = { id: string; setKey: string | null; games: number; placement: number }
type UnitUsage = Usage & Results & { threeStars: number }
type Comp = Results & { ids: Array<string>; setKey: string | null }
type Analytics = NonNullable<RecapSummary['analytics']>
type Stories = NonNullable<Analytics['stories']>
type Comparisons = NonNullable<Analytics['comparisons']>
type Habits = NonNullable<Analytics['habits']>
type RankedSets = Comparisons['rankedSets']
type Unit = RecapMatch['units'][number]
type AssetKind = 'units' | 'traits' | 'items'
type ResolveAsset = (setKey: string | null, id: string, kind: AssetKind) => { id: string; name?: string; iconPath?: string }
type Loadouts = NonNullable<RecapMatch['details']>['loadouts']
type BoardCandidate = Pick<RecapMatch, 'at' | 'setKey' | 'placement' | 'units'> & { threeStars: number; loadouts: Loadouts | undefined }
type CarryUnit = { id: string; setKey: string | null }
type CarryBuild = CarryUnit & { itemIds: Array<string> }
type BuildPerformance = CarryBuild & Performance
type PreparedCarry = { units: Map<string, CarryUnit>; builds: Map<string, CarryBuild> }
type PreparedMatch = {
    units: Map<string, Unit>
    threeStars: Set<string>
    threeStarCopies: number
    traits: Set<string>
    trio: Array<string> | null
    carry: PreparedCarry | null
    month: number
    utcDate: string
    vietnamDay: number
    heatmapSlot: number
}
type ScopeAccumulator = {
    add: (match: RecapMatch, prepared: PreparedMatch) => void
    finish: (asset: ResolveAsset, rankedSets: RankedSets, bestSetKey: string | null) => RecapSummary
}

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const SESSION_GAP_MS = RECAP_SESSION_GAP_MINUTES * 60_000
const MAX_RARE_GAMES = 2
const MIN_BUILD_GAMES = 3
const MIN_RANKED_GAMES = 10
const RANKED_TFT_QUEUE_ID = 1100

function tally<TKey>(counts: Map<TKey, number>, key: TKey) {
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    return count
}

function recordUsage(counts: Map<string, Usage>, id: string, setKey: string | null, placement: number) {
    const key = JSON.stringify([setKey, id])
    let row = counts.get(key)
    if (!row) {
        row = { id, setKey, games: 0, placement: 0 }
        counts.set(key, row)
    }
    row.games++
    row.placement += placement
}

function recordResult(row: Results, placement: number, isTopFour: boolean, isWin: boolean) {
    row.games++
    row.placement += placement
    if (isTopFour) row.topFour++
    if (isWin) row.wins++
}

function compareKeys(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0
}

function topEfficiency<T extends Results, TFields extends object>(counts: Map<string, T>, minGames: number, format: (row: T) => TFields) {
    const ranked: Array<[string, T]> = []
    for (const entry of counts) if (entry[1].games >= minGames) ranked.push(entry)
    ranked.sort(([aKey, a], [bKey, b]) =>
        b.topFour / b.games - a.topFour / a.games ||
        a.placement / a.games - b.placement / b.games ||
        b.games - a.games ||
        compareKeys(aKey, bKey),
    )
    return ranked.slice(0, 5).map(([, row]) => ({
        ...format(row), games: row.games, avgPlacement: row.placement / row.games, topFour: row.topFour, wins: row.wins,
    }))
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

function rankCarries<T extends Performance>(counts: Map<string, T>) {
    return [...counts].sort(([aKey, a], [bKey, b]) => favor(a, b) || compareKeys(aKey, bKey))
}

function topCarries<T extends Performance, TAssetFields extends object>(ranked: Array<[string, T]>, format: (row: T) => TAssetFields) {
    return ranked.slice(0, 5).map(([, row]) => ({
        ...format(row), games: row.games, avgPlacement: row.placement / row.games, topFour: row.topFour,
    }))
}

function compareBuilds(ranked: Array<[string, BuildPerformance]>, asset: ResolveAsset): Comparisons['builds'] {
    const firstByUnit = new Map<string, BuildPerformance | null>()
    const pairs: Array<{ key: string; setKey: string; first: BuildPerformance; second: BuildPerformance }> = []
    for (const [, build] of ranked) {
        if (build.games < MIN_BUILD_GAMES) break
        const { id, setKey } = build
        if (setKey === null) continue
        const key = JSON.stringify([setKey, id])
        const first = firstByUnit.get(key)
        if (first === undefined) {
            firstByUnit.set(key, build)
        } else if (first !== null) {
            pairs.push({ key, setKey, first, second: build })
            // Already paired from the two highest-frequency builds.
            firstByUnit.set(key, null)
        }
    }
    pairs.sort((a, b) => (b.first.games + b.second.games) - (a.first.games + a.second.games) || compareKeys(a.key, b.key))
    return pairs.slice(0, 5).map(({ setKey, first, second }) => ({
        unit: asset(setKey, first.id, 'units'),
        setKey,
        builds: [first, second].map(({ itemIds, games, placement, topFour }) => ({
            items: itemIds.map(id => asset(setKey, id, 'items')), games, avgPlacement: placement / games, topFour,
        })),
    }))
}

function createDetailsAccumulator() {
    let gamesWithBoards = 0, goldGames = 0, goldTotal = 0, goldMax = 0
    const units = new Map<string, CarryUnit & Performance>(), builds = new Map<string, BuildPerformance>()
    const levels = new Map<number, number>(), rounds = new Map<number, number>()
    return {
        add({ details, placement }: RecapMatch, carry: PreparedCarry | null) {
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
        finish(asset: ResolveAsset) {
            const rankedBuilds = rankCarries(builds)
            const summary: Pick<RecapSummary, 'carry' | 'endgame'> = {
                ...(gamesWithBoards > 0 && { carry: {
                    gamesWithBoards,
                    units: topCarries(rankCarries(units), ({ id, setKey }) => ({
                        ...asset(setKey, id, 'units'), setKey,
                    })),
                    builds: topCarries(rankedBuilds, ({ id, setKey, itemIds }) => ({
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
            return { summary, buildComparisons: compareBuilds(rankedBuilds, asset) }
        },
    }
}

function formatBoard({ units, loadouts, at, setKey, placement, threeStars }: BoardCandidate, asset: ResolveAsset) {
    let knownItems: Map<string, Array<string>> | undefined
    if (loadouts?.length) {
        const copies = new Map<string, number>()
        for (const { id } of units) tally(copies, id)
        knownItems = new Map()
        for (const { id, itemIds } of loadouts) {
            // The cache has unit IDs, not per-copy IDs, so duplicate units cannot be joined.
            if (copies.get(id) === 1) knownItems.set(id, itemIds)
        }
    }
    return {
        at, setKey, placement, threeStars,
        units: units.map(({ id, tier, equipped }) => {
            const itemIds = knownItems?.get(id)
            return {
                ...asset(setKey, id, 'units'), tier, equipped,
                ...(itemIds?.length && { items: itemIds.map(itemId => asset(setKey, itemId, 'items')) }),
            }
        }),
    }
}

function createRankedProgress() {
    const first: Results = { games: 0, placement: 0, topFour: 0, wins: 0 }
    let firstWindowStart = 0, firstWindowEnd = 0
    const latest: Array<Pick<RecapMatch, 'at' | 'placement'>> = []
    let totalRanked = 0

    function formatWindow({ games, placement, topFour, wins }: Results, firstAt: number, lastAt: number) {
        return { games, avgPlacement: placement / games, topFour, wins, firstAt, lastAt }
    }

    return {
        add(at: number, placement: number, isTopFour: boolean, isWin: boolean) {
            if (totalRanked < RECAP_RANKED_WINDOW) {
                if (totalRanked === 0) firstWindowStart = at
                firstWindowEnd = at
                recordResult(first, placement, isTopFour, isWin)
                latest.push({ at, placement })
            } else {
                const sample = latest[totalRanked % RECAP_RANKED_WINDOW]
                sample.at = at
                sample.placement = placement
            }
            totalRanked++
        },
        finish(): Habits['rankedProgress'] {
            if (totalRanked < 2 * RECAP_RANKED_WINDOW) return { totalRanked, early: null, late: null }

            const next = totalRanked % RECAP_RANKED_WINDOW
            const last = (next + RECAP_RANKED_WINDOW - 1) % RECAP_RANKED_WINDOW
            const recent: Results = { games: 0, placement: 0, topFour: 0, wins: 0 }
            for (const { placement } of latest) recordResult(recent, placement, placement <= 4, placement === 1)
            return {
                totalRanked,
                early: formatWindow(first, firstWindowStart, firstWindowEnd),
                late: formatWindow(recent, latest[next].at, latest[last].at),
            }
        },
    }
}

function createSessions() {
    let count = 0, mostGames = 0
    let games = 0, startedAt = 0, lastMatchAt = 0
    let lastSeconds: number | null = null
    let lastWasWin = false
    const longest = { startedAt: 0, lastMatchAt: 0, games: 0, spanSeconds: 0, estimatedEnd: false }
    const afterWins = { observed: 0, continued: 0 }
    const afterNonWins = { observed: 0, continued: 0 }

    function span() {
        return (lastMatchAt - startedAt) / 1000 + (lastSeconds ?? 0)
    }

    function isLongest(spanSeconds: number) {
        // A full tie keeps the earliest session because the stream is chronological.
        return longest.games === 0 || spanSeconds > longest.spanSeconds ||
            (spanSeconds === longest.spanSeconds && games > longest.games)
    }

    return {
        add(at: number, seconds: number | null, isWin: boolean) {
            const continues = count > 0 && at - lastMatchAt < SESSION_GAP_MS
            if (count > 0) {
                const previous = lastWasWin ? afterWins : afterNonWins
                previous.observed++
                if (continues) previous.continued++
                else {
                    const spanSeconds = span()
                    if (isLongest(spanSeconds)) {
                        longest.startedAt = startedAt
                        longest.lastMatchAt = lastMatchAt
                        longest.games = games
                        longest.spanSeconds = spanSeconds
                        longest.estimatedEnd = lastSeconds !== null
                    }
                    mostGames = Math.max(mostGames, games)
                }
            }
            if (!continues) {
                count++
                games = 0
                startedAt = at
            }
            games++
            lastMatchAt = at
            lastSeconds = seconds
            lastWasWin = isWin
        },
        finish(): Habits['sessions'] {
            const spanSeconds = span()
            return {
                count,
                mostGames: Math.max(mostGames, games),
                longest: count === 0 ? null : isLongest(spanSeconds)
                    ? { startedAt, lastMatchAt, games, spanSeconds, estimatedEnd: lastSeconds !== null }
                    : { ...longest },
                afterWins: { ...afterWins },
                afterNonWins: { ...afterNonWins },
            }
        },
    }
}

function createScopeAccumulator(): ScopeAccumulator {
    let games = 0, durationSeconds = 0, timedGames = 0, wins = 0, topFour = 0, placementTotal = 0
    let winStreak = 0, bottomFourStreak = 0, consecutiveWins = 0, consecutiveBottomFours = 0
    let topFourStreak = 0, consecutiveTopFours = 0
    let playDayStreak = 0, consecutivePlayDays = 0, lastPlayDay: number | null = null
    let firstGameAt: number | null = null, lastGameAt: number | null = null
    let busiestDay: RecapSummary['busiestDay'] = null
    let fastestWin: RecapSummary['fastestWin'] = null
    let mostDamage: RecapSummary['mostDamage'] = null
    let longestGame: Analytics['records']['longestGame'] = null
    let lastPlacement: number | null = null
    let bounceChances = 0, bounceTopFour = 0, bounceWins = 0
    let bestBounce: Stories['bounceBack']['best'] = null
    let memorableBoard: BoardCandidate | null = null
    const placements = Array<number>(8).fill(0)
    const monthly = Array.from({ length: 12 }, (): Results => ({ games: 0, placement: 0, topFour: 0, wins: 0 }))
    const heatmap = Array<number>(7 * 24).fill(0)
    const days = new Map<string, number>(), queues = new Map<number | null, number>(), sets = new Map<string | null, number>()
    const patches = new Map<string | null, number>()
    const units = new Map<string, UnitUsage>(), traits = new Map<string, Usage>(), items = new Map<string, Usage>()
    const comps = new Map<string, Comp>()
    const details = createDetailsAccumulator()
    const rankedProgress = createRankedProgress()
    const sessions = createSessions()

    return {
        add(match, { month, utcDate, vietnamDay, heatmapSlot, units: boardUnits, threeStars, threeStarCopies, traits: boardTraits, trio, carry }) {
            const { at, seconds, placement, setKey, damage } = match
            const isTopFour = placement <= 4, isWin = placement === 1
            if (match.queueId === RANKED_TFT_QUEUE_ID) rankedProgress.add(at, placement, isTopFour, isWin)
            sessions.add(at, seconds, isWin)
            if (lastPlacement !== null && lastPlacement >= 7) {
                bounceChances++
                if (isWin) bounceWins++
                if (isTopFour) {
                    bounceTopFour++
                    if (bestBounce === null || lastPlacement - placement > bestBounce.from - bestBounce.to) {
                        bestBounce = { from: lastPlacement, to: placement, at }
                    }
                }
            }
            lastPlacement = placement
            // Equal boards keep the earlier match because the stream is chronological.
            if (threeStarCopies > 0 && (memorableBoard === null || threeStarCopies > memorableBoard.threeStars ||
                (threeStarCopies === memorableBoard.threeStars && placement < memorableBoard.placement))) {
                memorableBoard = { at, setKey, placement, threeStars: threeStarCopies, units: match.units, loadouts: match.details?.loadouts }
            }
            games++
            placements[placement - 1]++
            placementTotal += placement
            if (isTopFour) topFour++
            if (isWin) {
                wins++
                if (match.winSeconds !== null && (fastestWin === null || match.winSeconds < fastestWin.seconds)) {
                    fastestWin = { at, seconds: match.winSeconds }
                }
            }
            if (seconds !== null) {
                durationSeconds += seconds
                timedGames++
                if (longestGame === null || seconds > longestGame.seconds) longestGame = { at, seconds }
            }
            if (damage !== null && (mostDamage === null || damage > mostDamage.damage)) mostDamage = { at, damage, placement }
            consecutiveWins = isWin ? consecutiveWins + 1 : 0
            consecutiveBottomFours = placement > 4 ? consecutiveBottomFours + 1 : 0
            consecutiveTopFours = isTopFour ? consecutiveTopFours + 1 : 0
            winStreak = Math.max(winStreak, consecutiveWins)
            bottomFourStreak = Math.max(bottomFourStreak, consecutiveBottomFours)
            topFourStreak = Math.max(topFourStreak, consecutiveTopFours)
            if (vietnamDay !== lastPlayDay) {
                consecutivePlayDays = lastPlayDay !== null && vietnamDay === lastPlayDay + 1 ? consecutivePlayDays + 1 : 1
                playDayStreak = Math.max(playDayStreak, consecutivePlayDays)
                lastPlayDay = vietnamDay
            }
            firstGameAt ??= at
            lastGameAt = at
            recordResult(monthly[month], placement, isTopFour, isWin)
            heatmap[heatmapSlot]++
            const dailyGames = tally(days, utcDate)
            if (!busiestDay || dailyGames > busiestDay.games || (dailyGames === busiestDay.games && utcDate < busiestDay.date)) {
                busiestDay = { date: utcDate, games: dailyGames }
            }
            tally(queues, match.queueId)
            tally(sets, setKey)
            tally(patches, match.patch)

            for (const id of boardUnits.keys()) {
                const key = JSON.stringify([id, setKey])
                let row = units.get(key)
                if (!row) {
                    row = { id, setKey, games: 0, placement: 0, topFour: 0, wins: 0, threeStars: 0 }
                    units.set(key, row)
                }
                recordResult(row, placement, isTopFour, isWin)
                if (threeStars.has(id)) row.threeStars++
            }
            for (const id of boardTraits) recordUsage(traits, id, setKey, placement)
            for (const id of match.items) recordUsage(items, id, setKey, placement)
            details.add(match, carry)
            if (!trio) return
            const key = JSON.stringify([...trio, setKey])
            let comp = comps.get(key)
            if (!comp) {
                comp = { ids: trio, setKey, games: 0, placement: 0, topFour: 0, wins: 0 }
                comps.set(key, comp)
            }
            recordResult(comp, placement, isTopFour, isWin)
        },
        finish(asset, rankedSets, bestSetKey) {
            function favorites<T extends Usage, TFields extends object>(counts: Map<string, T>, format: (row: T) => TFields) {
                return [...counts.values()].sort((a, b) => favor(a, b) || a.id.localeCompare(b.id)).slice(0, 5)
                    .map(row => ({
                        ...format(row), setKey: row.setKey, games: row.games, avgPlacement: row.placement / row.games,
                    }))
            }
            function formatComp(comp: Comp) {
                return {
                    setKey: comp.setKey, units: comp.ids.map(id => asset(comp.setKey, id, 'units')),
                    games: comp.games, avgPlacement: comp.placement / comp.games,
                }
            }
            let signature: Comp | null = null, best: Comp | null = null
            let classifiedGames = 0, rareGames = 0, rarePlacement = 0, rareTopFour = 0
            for (const comp of comps.values()) {
                if (!signature || favor(comp, signature) < 0) signature = comp
                if (comp.games >= 3 && (!best || comp.placement / comp.games < best.placement / best.games ||
                    (comp.placement / comp.games === best.placement / best.games && comp.games > best.games))) best = comp
                classifiedGames += comp.games
                if (comp.games <= MAX_RARE_GAMES) {
                    rareGames += comp.games
                    rarePlacement += comp.placement
                    rareTopFour += comp.topFour
                }
            }
            // A signature that occurs once or twice is still not an experiment.
            if (signature && signature.games <= MAX_RARE_GAMES) {
                rareGames -= signature.games
                rarePlacement -= signature.placement
                rareTopFour -= signature.topFour
            }
            const signatureComp = signature && formatComp(signature)
            const { summary, buildComparisons } = details.finish(asset)
            return {
                games, durationSeconds, timedGames, wins, topFour, placementTotal, placements,
                months: monthly.map(row => row.games),
                activeDays: days.size, busiestDay, firstGameAt, lastGameAt, winStreak, bottomFourStreak, fastestWin, mostDamage,
                queues: breakdown(queues).map(([queueId, count]) => ({ queueId, games: count })),
                sets: breakdown(sets).map(([setKey, count]) => ({ setKey, games: count })),
                patches: breakdown(patches).map(([patch, count]) => ({ patch, games: count })),
                units: favorites(units, ({ id, setKey, threeStars }) => ({ ...asset(setKey, id, 'units'), threeStars })),
                traits: favorites(traits, ({ id, setKey }) => asset(setKey, id, 'traits')),
                items: favorites(items, ({ id, setKey }) => asset(setKey, id, 'items')),
                signatureComp, bestComp: best && formatComp(best),
                ...summary,
                analytics: {
                    comparisons: { builds: buildComparisons, rankedSets, bestSetKey },
                    habits: { rankedProgress: rankedProgress.finish(), sessions: sessions.finish() },
                    monthly: monthly.flatMap((row, month) => row.games > 0 ? [{
                        month, games: row.games, placementTotal: row.placement, topFour: row.topFour, wins: row.wins,
                    }] : [],
                    ),
                    heatmap,
                    records: { topFourStreak, playDayStreak, longestGame },
                    efficiency: {
                        units: topEfficiency(units, 5, ({ id, setKey }) => ({ unit: asset(setKey, id, 'units'), setKey })),
                        trios: topEfficiency(comps, 3, ({ ids, setKey }) => ({
                            units: ids.map(id => asset(setKey, id, 'units')), setKey,
                        })),
                    },
                    stories: {
                        bounceBack: { chances: bounceChances, topFour: bounceTopFour, wins: bounceWins, best: bestBounce },
                        variety: {
                            classifiedGames, distinctTrios: comps.size,
                            signature: signature && signatureComp && { ...signatureComp, topFour: signature.topFour },
                            rare: rareGames > 0 ? { games: rareGames, avgPlacement: rarePlacement / rareGames, topFour: rareTopFour } : null,
                        },
                        memorableBoard: memorableBoard && formatBoard(memorableBoard, asset),
                    },
                },
            }
        },
    }
}

// The caller streams unique matches in ascending game time. Prepare each match once for both scopes.
export function createRecapAccumulator() {
    const year = createScopeAccumulator()
    const sets = new Map<string | null, ScopeAccumulator>()
    const rankedBySet = new Map<string | null, Results>()
    return {
        add(match: RecapMatch) {
            let set = sets.get(match.setKey)
            if (!set) {
                set = createScopeAccumulator()
                sets.set(match.setKey, set)
            }

            const units = new Map<string, Unit>()
            const threeStars = new Set<string>()
            let threeStarCopies = 0
            for (const unit of match.units) {
                const current = units.get(unit.id)
                if (!current || priority(unit, current) < 0) units.set(unit.id, unit)
                if (unit.tier >= 3) threeStars.add(unit.id)
                if (unit.tier === 3) threeStarCopies++
            }
            const equipped = [...units.values()].filter(unit => unit.equipped > 0)
            const trio = equipped.length < 3 ? null : equipped.sort(priority).slice(0, 3).map(unit => unit.id).sort()
            const date = new Date(match.at)
            const month = date.getUTCMonth(), utcDate = date.toISOString().slice(0, 10)
            const vietnamTime = date.setTime(match.at + 7 * HOUR_MS)
            const vietnamDay = Math.floor(vietnamTime / DAY_MS)
            const weekday = (date.getUTCDay() + 6) % 7 // Monday first
            const prepared = {
                units, threeStars, threeStarCopies, traits: new Set(match.traits), trio, carry: prepareCarry(match.details?.loadouts, match.setKey),
                month, utcDate, vietnamDay, heatmapSlot: weekday * 24 + date.getUTCHours(),
            }
            year.add(match, prepared)
            set.add(match, prepared)
            if (match.queueId === RANKED_TFT_QUEUE_ID) {
                let results = rankedBySet.get(match.setKey)
                if (!results) {
                    results = { games: 0, placement: 0, topFour: 0, wins: 0 }
                    rankedBySet.set(match.setKey, results)
                }
                recordResult(results, match.placement, match.placement <= 4, match.placement === 1)
            }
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
            const rankedSets: RankedSets = []
            const bySet = [...sets].sort(([a], [b]) => a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'en', { numeric: true }))
                .map(([setKey, set]) => {
                    const results = rankedBySet.get(setKey)
                    if (!results) return { setKey, summary: set.finish(asset, [], null) }
                    const { games, placement, topFour, wins } = results
                    const row = { setKey, games, avgPlacement: placement / games, topFour, wins }
                    rankedSets.push(row)
                    return { setKey, summary: set.finish(asset, [row], null) }
                })
            rankedSets.sort((a, b) =>
                b.topFour / b.games - a.topFour / a.games ||
                b.wins / b.games - a.wins / a.games ||
                a.avgPlacement - b.avgPlacement ||
                b.games - a.games ||
                (a.setKey === b.setKey ? 0 : a.setKey === null ? 1 : b.setKey === null ? -1 : compareKeys(a.setKey, b.setKey)),
            )
            const bestSetKey = rankedSets.find(row => row.setKey !== null && row.games >= MIN_RANKED_GAMES)?.setKey ?? null
            return { summary: year.finish(asset, rankedSets, bestSetKey), bySet }
        },
    }
}
