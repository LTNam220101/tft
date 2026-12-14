import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import type { EconomyInput } from '~/economyPlanner'
import { planEconomy } from '~/economyPlanner'

const DESCRIPTION = 'Compare saving and spending now. Find how much gold you can spend without missing your target on a future round.'

export const Route = createFileRoute('/economy')({
    head: () => ({
        meta: [{ title: 'TFT Economy Planner — T-Flex-T' }, { name: 'description', content: DESCRIPTION }],
        links: [{ rel: 'canonical', href: 'https://tflext.gnoulman.com/economy' }],
    }),
    component: EconomyPage,
})

const DEFAULT_PLAN: EconomyInput = { gold: 32, spend: 10, rounds: 4, target: 50, baseIncome: 5, bonusIncome: 0 }
const PANEL = 'rounded-2xl border border-white/10 bg-[#16161f] p-4 sm:p-5'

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
            className="mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#101019] px-2.5 py-2 text-base text-white focus-visible:outline-2 focus-visible:outline-amber-400" />
    </label>
}

function EconomyPage() {
    const [input, setInput] = useState(DEFAULT_PLAN)
    const plan = planEconomy(input)
    const { maxSpend } = plan
    const update = (field: keyof EconomyInput, value: number) => setInput(previous => field === 'gold'
        ? { ...previous, gold: value, spend: Math.min(previous.spend, value) }
        : { ...previous, [field]: value })
    const gap = input.target - plan.planned

    return <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 text-gray-100 sm:px-6">
        <header>
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">Round planner</p>
            <h1 className="mt-1 text-3xl font-black">TFT Economy Planner</h1>
            <p className="mt-2 text-sm text-gray-300">{DESCRIPTION}</p>
        </header>
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <section aria-labelledby="economy-inputs" className={PANEL}>
                <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 id="economy-inputs" className="font-bold">Your plan</h2>
                    <button type="button" onClick={() => setInput(DEFAULT_PLAN)} className="text-xs font-semibold text-amber-300 hover:underline">Reset</button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <NumberField label="Current gold" value={input.gold} max={500} onChange={value => update('gold', value)} />
                    <NumberField label="Spend now" value={input.spend} max={input.gold} onChange={value => update('spend', value)} />
                    <NumberField label="Target gold" value={input.target} max={500} onChange={value => update('target', value)} />
                    <NumberField label="Rounds ahead" value={input.rounds} min={1} max={10} onChange={value => update('rounds', value)} />
                    <NumberField label="Base gold / round" value={input.baseIncome} max={10} onChange={value => update('baseIncome', value)} />
                    <NumberField label="Extra gold / round" value={input.bonusIncome} max={15} onChange={value => update('bonusIncome', value)} />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-gray-400">Use extra gold for a fixed estimate of win, streak, or other income. It applies after interest each round.</p>
            </section>
            <section aria-labelledby="economy-outcome" className={`${PANEL} min-w-0`}>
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
            </section>
        </div>
        <p className="text-xs leading-relaxed text-gray-400">Standard interest: 1g per 10g held before payout, capped at 5g. The forecast assumes no further spending, sales, or changes in round income. Special effects that change interest are not modeled.</p>
    </main>
}
