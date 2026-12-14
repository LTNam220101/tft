import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { api } from '../../convex/_generated/api'
import type { EconomyInput } from '~/economyPlanner'
import { planEconomy, planLevelTiming } from '~/economyPlanner'
import { BUY_XP_AMOUNT, BUY_XP_COST, MAX_LEVEL, MIN_LEVEL, REROLL_COST, getRollRules } from '~/rollGame/engine'

const DESCRIPTION = 'Plan your gold, compare interest, and find when you can level up without sacrificing your roll budget.'

export const Route = createFileRoute('/economy')({
    head: () => ({
        meta: [{ title: 'TFT Economy Planner — T-Flex-T' }, { name: 'description', content: DESCRIPTION }],
        links: [{ rel: 'canonical', href: 'https://tflext.gnoulman.com/economy' }],
    }),
    component: EconomyPage,
})

const DEFAULT_PLAN: EconomyInput = { gold: 32, spend: 10, rounds: 4, target: 50, baseIncome: 5, bonusIncome: 0 }
const PANEL = 'rounded-2xl border border-white/10 bg-[#16161f] p-4 sm:p-5'
const LEVELS = Array.from({ length: MAX_LEVEL - MIN_LEVEL + 1 }, (_, index) => MIN_LEVEL + index)
const MODES = [{ id: 'gold', label: 'Gold forecast' }, { id: 'level', label: 'Level timing' }] as const
const FIELD = 'mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#101019] px-2.5 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-amber-400'

function NumberField({ label, value, min = 0, max, onChange }: {
    label: string; value: number; min?: number; max: number; onChange: (value: number) => void
}) {
    return <label className="block text-xs font-semibold text-gray-300">
        {label}
        <input type="number" min={min} max={max} step={1} inputMode="numeric" value={value}
            onChange={event => {
                const entered = event.currentTarget.valueAsNumber
                onChange(Number.isFinite(entered) ? Math.max(min, Math.min(max, Math.trunc(entered))) : min)
            }}
            className={FIELD} />
    </label>
}

function EconomyPage() {
    const [input, setInput] = useState(DEFAULT_PLAN)
    const [mode, setMode] = useState<(typeof MODES)[number]['id']>('gold')
    const [resetKey, setResetKey] = useState(0)
    const plan = mode === 'gold' ? planEconomy(input) : null
    const maxSpend = plan?.maxSpend ?? null
    const gap = plan ? input.target - plan.planned : 0
    const update = (field: keyof EconomyInput, value: number) => setInput(previous => field === 'gold'
        ? { ...previous, gold: value, spend: Math.min(previous.spend, value) }
        : { ...previous, [field]: value })
    return <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 text-gray-100 sm:px-6">
        <header>
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">Round planner</p>
            <h1 className="mt-1 text-3xl font-black">TFT Economy Planner</h1>
            <p className="mt-2 text-sm text-gray-300">{DESCRIPTION}</p>
        </header>
        <div role="group" aria-label="Economy tools" className="inline-flex gap-1 rounded-lg border border-white/15 bg-[#16161f] p-1">
            {MODES.map(({ id, label }) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
                className="rounded-md px-3 py-1.5 text-sm font-semibold text-gray-300 hover:bg-white/10 aria-pressed:bg-amber-400 aria-pressed:text-gray-950">{label}</button>)}
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <section aria-labelledby="economy-inputs" className={PANEL}>
                <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 id="economy-inputs" className="font-bold">Your plan</h2>
                    <button type="button" onClick={() => { setInput(DEFAULT_PLAN); setResetKey(key => key + 1) }}
                        className="text-xs font-semibold text-amber-300 hover:underline">Reset</button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <NumberField label="Current gold" value={input.gold} max={500} onChange={value => update('gold', value)} />
                    {mode === 'gold' && <>
                        <NumberField label="Spend now" value={input.spend} max={input.gold} onChange={value => update('spend', value)} />
                        <NumberField label="Target gold" value={input.target} max={500} onChange={value => update('target', value)} />
                    </>}
                    <NumberField label="Rounds ahead" value={input.rounds} min={1} max={10} onChange={value => update('rounds', value)} />
                    <NumberField label="Base gold / round" value={input.baseIncome} max={10} onChange={value => update('baseIncome', value)} />
                    <NumberField label="Extra gold / round" value={input.bonusIncome} max={15} onChange={value => update('bonusIncome', value)} />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-gray-400">Use extra gold for a fixed estimate of win, streak, or other income. It applies after interest each round.</p>
            </section>
            <LevelTiming key={resetKey} active={mode === 'level'} economy={input} />
            {plan && <section aria-labelledby="economy-outcome" className={`${PANEL} min-w-0`}>
                <h2 id="economy-outcome" className="font-bold">Budget and forecast</h2>
                <div aria-live="polite" className="mt-3 rounded-xl border border-amber-400/25 bg-amber-400/8 p-3">
                    {maxSpend === null
                        ? <p className="text-sm text-amber-200">Even without spending, you reach only <strong>{plan.hold}g</strong>, {input.target - plan.hold}g short of your target.</p>
                        : <p className="text-sm text-amber-100">Spend up to <strong className="text-2xl tabular-nums text-amber-300">{maxSpend}g</strong> now and still reach {input.target}g.</p>}
                    <p className={`mt-1 text-xs ${gap > 0 ? 'text-amber-200' : 'text-gray-300'}`}>
                        Planned spend ends at <strong>{plan.planned}g</strong>{gap > 0 ? ` (${gap}g short)` : ''} · {plan.interestLost}g less interest than saving.
                    </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold">
                    {maxSpend !== null && maxSpend !== input.spend && <button type="button" onClick={() => update('spend', maxSpend)}
                        className="rounded-lg bg-amber-400 px-3 py-1.5 text-gray-950 hover:bg-amber-300">Use max spend</button>}
                    {input.spend > 0 && <Link to="/roll-odds" search={{ gold: input.spend }} className="text-amber-300 hover:underline">Try {input.spend}g in Roll Odds →</Link>}
                </div>
                <table className="mt-3 w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
                    <caption className="sr-only">Gold and interest after each payout</caption>
                    <thead className="border-b border-white/15 text-gray-300">
                        <tr><th scope="col" className="w-1/4 py-2 text-left">Round</th><th scope="col">Save</th><th scope="col">Spend {input.spend}g now</th></tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                        <tr><th scope="row" className="py-2 text-left font-medium">Now</th><td>{input.gold}g</td><td>{input.gold - input.spend}g</td></tr>
                        {plan.timeline.map(row => <tr key={row.round}>
                            <th scope="row" className="py-2 text-left font-medium">+{row.round}</th>
                            <td>{row.hold}g <span className="block text-gray-400 sm:inline">(+{row.holdInterest}g interest)</span></td>
                            <td className={row.planned >= input.target ? 'font-semibold text-emerald-300' : ''}>
                                {row.planned}g <span className="block font-normal text-gray-400 sm:inline">(+{row.spendInterest}g interest)</span>
                            </td>
                        </tr>)}
                    </tbody>
                </table>
            </section>}
        </div>
        <p className="text-xs leading-relaxed text-gray-400">Standard interest: 1g per 10g held before payout, capped at 5g. The forecast assumes no further spending, sales, or changes in round income. Special effects that change interest are not modeled.</p>
    </main>
}

function LevelTiming({ active, economy }: { active: boolean; economy: EconomyInput }) {
    const activeSet = useQuery(api.sets.getActive, active ? {} : 'skip')
    const [level, setLevel] = useState(7)
    const [targetLevel, setTargetLevel] = useState(8)
    const [xp, setXp] = useState(40)
    const [reserve, setReserve] = useState(10)
    const [xpPerRound, setXpPerRound] = useState(2)

    if (!active) return null
    if (!activeSet) return <p role="status" className={PANEL}>{activeSet === undefined ? 'Loading level rules…' : 'No active set configured.'}</p>

    const rules = getRollRules(activeSet.setKey)
    const xpMax = rules.xpToNext[level] - 1
    const timings = planLevelTiming({ ...economy, level, targetLevel, xp: Math.min(xp, xpMax), reserve, xpPerRound },
        { toNext: rules.xpToNext, maxLevel: MAX_LEVEL, amount: BUY_XP_AMOUNT, cost: BUY_XP_COST })
    const earliest = timings.find(row => row.rollGold !== null)
    const roll = timings.find(row => row.rollGold !== null && row.rollGold >= REROLL_COST)

    return <section aria-labelledby="level-timing-title" className={`${PANEL} min-w-0`}>
        <h2 id="level-timing-title" className="font-bold">Level timing <span className="ml-1 text-xs font-normal text-gray-400">{rules.name} XP rules</span></h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-gray-300">
                Current level
                <select value={level} className={FIELD} onChange={event => {
                    const next = Number(event.currentTarget.value)
                    setLevel(next)
                    setXp(0)
                    setTargetLevel(current => Math.max(current, next + 1))
                }}>
                    {LEVELS.slice(0, -1).map(value => <option key={value}>{value}</option>)}
                </select>
            </label>
            <label className="text-xs font-semibold text-gray-300">
                Target level
                <select value={targetLevel} className={FIELD} onChange={event => setTargetLevel(Number(event.currentTarget.value))}>
                    {LEVELS.filter(value => value > level).map(value => <option key={value}>{value}</option>)}
                </select>
            </label>
            <NumberField label={`Current XP (out of ${xpMax + 1})`} value={Math.min(xp, xpMax)} max={xpMax} onChange={setXp} />
            <NumberField label="Gold to keep after rolling" value={reserve} max={500} onChange={setReserve} />
            <NumberField label="Passive XP / round" value={xpPerRound} max={10} onChange={setXpPerRound} />
        </div>
        <div aria-live="polite" className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/8 p-3 text-sm text-amber-100">
            {earliest
                ? <p>Earliest: <strong className="text-amber-300">{earliest.round === 0 ? 'Now' : `Round +${earliest.round}`}</strong> · Level {earliest.level} · {earliest.rollGold}g available to roll.</p>
                : <p>Can’t reach level {targetLevel} and keep {reserve}g within {economy.rounds} rounds.</p>}
        </div>
        <table className="mt-3 w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
            <caption className="sr-only">Cost and roll budget if you level on each round</caption>
            <thead className="border-b border-white/15 text-gray-300">
                <tr><th scope="col" className="py-2 text-left">Round</th><th scope="col">Gold</th><th scope="col">XP cost</th><th scope="col">After XP</th><th scope="col">Roll budget</th></tr>
            </thead>
            <tbody className="divide-y divide-white/10">
                {timings.map(row => <tr key={row.round} className={row === earliest ? 'bg-amber-400/8' : undefined}>
                    <th scope="row" className="py-2 text-left font-medium">{row.round === 0 ? 'Now' : `+${row.round}`}</th>
                    <td>{row.gold}g</td>
                    <td>{row.xpGold ? `${row.xpGold}g` : 'Free'}</td>
                    <td>{row.afterLevel < 0 ? <span className="text-amber-200">{-row.afterLevel}g short</span> : `${row.afterLevel}g`}</td>
                    <td>{row.rollGold === null ? '—' : `${row.rollGold}g`}</td>
                </tr>)}
            </tbody>
        </table>
        {roll?.rollGold != null && <Link to="/roll-odds"
            search={{ gold: roll.rollGold, level: roll.level, xp: roll.xp }}
            className="mt-3 inline-block text-sm font-semibold text-amber-300 hover:underline">
            Try {roll.rollGold}g at level {roll.level} ({roll.round ? `round +${roll.round}` : 'now'}) in Roll Odds →
        </Link>}
        <p className="mt-3 text-xs leading-relaxed text-gray-400">Each row assumes you save all gold and buy XP only on that round in blocks of {BUY_XP_AMOUNT} XP for {BUY_XP_COST}g. Roll budget is what remains above your reserve; it includes refreshes and unit purchases.</p>
    </section>
}
