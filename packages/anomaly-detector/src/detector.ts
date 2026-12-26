import { buildIsolationForest, isolationScore, type IsolationForestParams } from './isolationForest.js'
import { metricFeatureVector, type MetricPoint } from './metrics.js'

export interface DetectorOptions {
  /** Points needed before the first forest can be built. */
  warmupSize?: number
  /** Rebuild the forest from the trailing normal window every this many ingested points. */
  rebuildInterval?: number
  /** Raw isolation score above this counts as a candidate anomaly. */
  threshold?: number
  /** Consecutive candidate points required before actually flagging — damps single-tick noise. */
  persistRequired?: number
  numTrees?: number
  sampleSize?: number
  seed?: number
}

export interface DetectorResult {
  score: number
  /** True only once `persistRequired` consecutive points scored above the threshold. */
  anomalous: boolean
}

const DEFAULTS: Required<DetectorOptions> = {
  warmupSize: 30,
  rebuildInterval: 20,
  threshold: 0.62,
  persistRequired: 3,
  numTrees: 100,
  sampleSize: 128,
  seed: 1,
}

/** Scores one service's metric stream with an isolation forest rebuilt from a trailing "normal"
 * window. The window only accepts points that weren't themselves flagged, so a sustained incident
 * doesn't slowly retrain the forest to consider itself normal. */
export class AnomalyDetector {
  private readonly opts: Required<DetectorOptions>
  private normalWindow: number[][] = []
  private forest: IsolationForestParams | undefined
  private sinceRebuild = 0
  private consecutiveCandidates = 0

  constructor(options: DetectorOptions = {}) {
    this.opts = { ...DEFAULTS, ...options }
  }

  ingest(point: MetricPoint): DetectorResult {
    const vec = metricFeatureVector(point)

    if (!this.forest) {
      this.normalWindow.push(vec)
      if (this.normalWindow.length >= this.opts.warmupSize) this.rebuild()
      return { score: 0, anomalous: false }
    }

    const score = isolationScore(this.forest, vec)
    const candidate = score > this.opts.threshold
    this.consecutiveCandidates = candidate ? this.consecutiveCandidates + 1 : 0
    const anomalous = this.consecutiveCandidates >= this.opts.persistRequired

    if (!candidate) {
      this.normalWindow.push(vec)
      if (this.normalWindow.length > this.opts.warmupSize * 3) this.normalWindow.shift()
    }

    this.sinceRebuild++
    if (this.sinceRebuild >= this.opts.rebuildInterval && this.normalWindow.length >= this.opts.warmupSize) {
      this.rebuild()
    }

    return { score, anomalous }
  }

  private rebuild(): void {
    this.forest = buildIsolationForest(this.normalWindow, this.opts.numTrees, this.opts.sampleSize, this.opts.seed)
    this.sinceRebuild = 0
  }
}
