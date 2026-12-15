export function boardKey(keys) {
  return keys.slice().sort().join(',')
}

export function assessReference(keys, candidates, referenceScore, topK) {
  const expected = new Set(keys)
  const exactKey = boardKey(keys)
  let exactRank = null
  let bestRank = null
  let shared = 0
  let scoresAbove = 0
  let scoresTied = 0
  for (const [index, candidate] of candidates.entries()) {
    if (candidate.score > referenceScore) scoresAbove++
    if (candidate.score === referenceScore) scoresTied++
    if (exactRank === null && boardKey(candidate.keys) === exactKey) exactRank = index + 1
    const overlap = new Set(candidate.keys.filter(key => expected.has(key))).size
    if (bestRank === null || overlap > shared) {
      shared = overlap
      bestRank = index + 1
    }
  }
  return {
    exactRank,
    exactTopK: exactRank !== null && exactRank <= topK,
    bestOverlap: { shared, total: keys.length, rank: bestRank },
    referenceScore,
    bestScore: candidates[0]?.score ?? null,
    // Estimate only when the reference was not emitted. Existing ties can occupy either side.
    ifInserted: exactRank === null ? [scoresAbove + 1, scoresAbove + scoresTied + 1] : null,
  }
}
