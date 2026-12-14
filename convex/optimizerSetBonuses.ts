/**
 * Per-set extras on top of generic trait scoring in `calculateTeamScoreFromCounts`.
 * Add a branch in `setSpecificTeamScoreDelta` when a new TFT set needs custom rules.
 */

export type ScoreLine = { label: string; points: number };

/**
 * In breakdowns, report only changes that contribute to the score.
 * Omit the output array during beam search to avoid collecting explanations for discarded boards.
 */
export function recordScore(lines: Array<ScoreLine> | undefined, label: string, points: number) {
    if (lines && points !== 0) lines.push({ label, points });
    return points;
}

/** Penalize expensive shop units on early boards, not champions obtainable by an eligible unlock quest. */
export function highCostUnitPenalty(champion: {
    cost?: number;
    unlock?: { level?: number; conditions: ReadonlyArray<string> };
}, teamLevel: number): number {
    const { cost = 0, unlock } = champion;
    const penalty = teamLevel === 7 ? (cost >= 5 ? -50 : cost === 4 ? -16 : 0)
        : teamLevel === 8 && cost >= 5 ? -25 : 0;
    if (penalty && (cost === 4 || cost === 5) &&
        unlock?.conditions.length && (unlock.level ?? 0) <= teamLevel) return 0;
    return penalty;
}

/** Generic trait synergy score (same rules as `calculateTeamScoreFromCounts` main loop). */
export function scoreCoreTraitContribution(
    rawTraitCounts: Record<string, number>,
    traitMap: Map<string, any>,
    mode: "wide" | "deep" | "bronze",
    emblemCounts: Record<string, number>,
    lines?: Array<ScoreLine>,
): number {
    let totalScore = 0;
    for (const [traitId, count] of Object.entries(rawTraitCounts)) {
        const traitDef = traitMap.get(traitId);
        if (!traitDef || !traitDef.effects) continue;

        const activeEffects = traitDef.effects.filter((eff: any) => count >= eff.min_units);
        const hasEmblem = Boolean(emblemCounts[traitId]);
        let points: number;
        if (activeEffects.length === 0) {
            if (!hasEmblem) continue;
            points = -100;
        } else if (mode === "wide") {
            points = 5;
        } else if (mode === "bronze") {
            points = traitDef.unique ? 5 : activeEffects.length === 1 ? (hasEmblem ? 25 : 20) : -10 * (activeEffects.length - 1);
        } else if (traitDef.unique) {
            points = 1;
        } else {
            const threshold = activeEffects[activeEffects.length - 1].min_units;
            points = hasEmblem ? threshold * threshold * threshold : threshold * threshold;
        }

        totalScore += points;
        if (lines) {
            const name = traitDef.name ?? traitId;
            const label = activeEffects.length === 0 ? `${name} emblem not activated`
                : traitDef.unique ? `${name} (unique)`
                    : `${name} ${activeEffects[activeEffects.length - 1].min_units}${hasEmblem ? ' (emblem)' : ''}`;
            lines.push({ label, points });
        }
    }
    return totalScore;
}

export function setSpecificTeamScoreDelta(
    setKey: string,
    rawTraitCounts: Record<string, number>,
    traitMap: Map<string, any>,
    team: any[],
): number {
    switch (setKey) {
        case "TFTSet16":
            return tftSet16TeamScoreDelta(rawTraitCounts, traitMap, team);
        default:
            return 0;
    }
}

/** Set 16: Ryze / regions, Tibber–Annie, Yone–Yasuo */
function tftSet16TeamScoreDelta(
    rawTraitCounts: Record<string, number>,
    traitMap: Map<string, any>,
    team: any[],
): number {
    let delta = 0;
    const teamKeys = new Set(team.map((c) => c.key));

    if (teamKeys.has("TFT16_Ryze")) {
        let regionCount = 0;
        for (const [traitId, count] of Object.entries(rawTraitCounts)) {
            const traitDef = traitMap.get(traitId);
            if (traitDef?.isRegion) {
                const active = traitDef.effects?.some((eff: any) => count >= eff.min_units);
                if (active) {
                    regionCount++;
                }
            }
        }
        delta += regionCount < 4 ? -100 * (4 - regionCount) : 100 * regionCount;
    }

    if (teamKeys.has("TFT16_Tibber") && !teamKeys.has("TFT16_Annie")) delta -= 100;
    else if (teamKeys.has("TFT16_Tibber") && teamKeys.has("TFT16_Annie")) delta += 50;

    if (teamKeys.has("TFT16_Yone") && !teamKeys.has("TFT16_Yasuo")) delta -= 100;
    else if (teamKeys.has("TFT16_Yone") && teamKeys.has("TFT16_Yasuo")) delta += 100;

    return delta;
}
