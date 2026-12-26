/**
 * Isolation Forest, from scratch, no dependency: anomalies are "few and different", so random splits
 * isolate them in fewer steps than normal points. Same technique as the one in the autoencoders demo,
 * generalized to any number of numeric features (here: cpu, latencyMs, errorRate).
 */
import { mulberry32 } from './stats.js'

interface TreeNode {
  /** Leaf when both are undefined. */
  splitFeature?: number
  splitValue?: number
  left?: TreeNode
  right?: TreeNode
  /** Leaf only: how many training points reached here, for the size-correction term. */
  size?: number
}

export interface IsolationForestParams {
  trees: TreeNode[]
  sampleSize: number
  seed: number
}

/** Average path length of an unsuccessful BST search over n points (Liu, Ting & Zhou 2008, eq. 1). */
function averagePathLength(n: number): number {
  if (n <= 1) return 0
  const EULER_MASCHERONI = 0.5772156649
  return 2 * (Math.log(n - 1) + EULER_MASCHERONI) - (2 * (n - 1)) / n
}

function buildTree(data: number[][], rand: () => number, depth: number, maxDepth: number): TreeNode {
  if (depth >= maxDepth || data.length <= 1) return { size: data.length }

  const nFeatures = data[0]!.length
  const feature = Math.floor(rand() * nFeatures)
  let min = Infinity
  let max = -Infinity
  for (const row of data) {
    const v = row[feature]!
    if (v < min) min = v
    if (v > max) max = v
  }
  if (min === max) return { size: data.length } // every point identical on this feature: can't split further usefully

  const splitValue = min + rand() * (max - min)
  const left = data.filter((row) => row[feature]! < splitValue)
  const right = data.filter((row) => row[feature]! >= splitValue)
  if (left.length === 0 || right.length === 0) return { size: data.length }

  return {
    splitFeature: feature,
    splitValue,
    left: buildTree(left, rand, depth + 1, maxDepth),
    right: buildTree(right, rand, depth + 1, maxDepth),
  }
}

export function buildIsolationForest(data: number[][], numTrees = 100, sampleSize = 256, seed = 1): IsolationForestParams {
  const rand = mulberry32(seed)
  const effectiveSampleSize = Math.min(sampleSize, data.length)
  const maxDepth = Math.ceil(Math.log2(Math.max(2, effectiveSampleSize)))

  const trees: TreeNode[] = []
  for (let t = 0; t < numTrees; t++) {
    const sample: number[][] = []
    for (let i = 0; i < effectiveSampleSize; i++) sample.push(data[Math.floor(rand() * data.length)]!)
    trees.push(buildTree(sample, rand, 0, maxDepth))
  }
  return { trees, sampleSize: effectiveSampleSize, seed }
}

function pathLength(node: TreeNode, point: number[], depth: number): number {
  if (node.splitFeature === undefined) return depth + averagePathLength(node.size ?? 1)
  const branch = point[node.splitFeature]! < node.splitValue! ? node.left! : node.right!
  return pathLength(branch, point, depth + 1)
}

/** Anomaly score in (0, 1): close to 1 means isolated in very few splits (anomalous), close to 0.5 or
 * below means a path length close to what's expected for a normal point (Liu, Ting & Zhou 2008, eq. 2). */
export function isolationScore(forest: IsolationForestParams, point: number[]): number {
  const avg = forest.trees.reduce((sum, tree) => sum + pathLength(tree, point, 0), 0) / forest.trees.length
  const c = averagePathLength(forest.sampleSize)
  return Math.pow(2, -avg / (c || 1))
}
