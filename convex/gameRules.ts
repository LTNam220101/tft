type BoardChampion = { key?: string; name?: string }
type BoardTrait = { id: string; name?: string; amount?: number }

export const KDA_TRAIT_ID = 'DA_KDA19'
export type EmblemPriority = 1 | 2 | 3
export type ChampionStar = 1 | 2 | 3

export const COLLAB_TRAIT_ID = 'DA_Collab19'
export const SMEECH_UNLOCK = { championKey: 'DA_Smeech19', level: 9, activeTraits: 9 } as const

function isElderDragon(champion: BoardChampion | null | undefined) {
  return champion?.key === 'DA_18_ElderDragon' || champion?.key === 'TFT18_ElderDragon' ||
    champion?.name?.toLowerCase().includes('elder dragon') === true
}

export function getChampionSlotCost(champion: BoardChampion | null | undefined): number {
  return champion?.key === 'DA_BaronNashor19' || isElderDragon(champion) ? 2 : 1
}

export function getChampionTraitAmount(
  champion: BoardChampion | null | undefined,
  trait: BoardTrait,
  star = 1,
): number {
  if (trait.id === KDA_TRAIT_ID) return star
  if (isElderDragon(champion) &&
      (trait.id.toLowerCase().includes('riftbeast') || trait.name?.toLowerCase().includes('riftbeast'))) return 2
  return trait.amount ?? 1
}

/** Trait Ladder assumes native K/DA units are upgraded, not units that only gain it from an emblem. */
export function getTraitLadderDefaultStar(champion?: { traits?: ReadonlyArray<{ id: string }> }): ChampionStar {
  return champion?.traits?.some(trait => trait.id === KDA_TRAIT_ID) ? 2 : 1
}

/** A K/DA Emblem contributes its holder's stars, just like a native member. */
export function getEmblemTraitAmount(traitId: string, star: number): number {
  return traitId === KDA_TRAIT_ID ? star : 1
}

export function getSetLabel(setKey?: string): string {
  return setKey ? setKey.replace(/^TFTSet/, 'Set ') : 'TFT'
}
