/** Seeded PRNG so forests and bootstrap intervals are reproducible run to run. Same approach as rag-eval/agent-eval. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function percentile(sorted: number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))
  return sorted[i]!
}

/** 95% bootstrap CI of the mean, resampling values with replacement. */
export function bootstrapCI(values: number[], resamples = 2000, seed = 1): [number, number] {
  const rand = mulberry32(seed)
  const n = values.length
  const means: number[] = []
  for (let r = 0; r < resamples; r++) {
    let s = 0
    for (let i = 0; i < n; i++) s += values[Math.floor(rand() * n)]!
    means.push(s / n)
  }
  means.sort((a, b) => a - b)
  return [percentile(means, 0.025), percentile(means, 0.975)]
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN
}
