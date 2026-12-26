import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)

/** Resolves an installed package's own `bin` entry to an absolute path, so it can be spawned with
 * `node <path> ...args` regardless of whether `node_modules/.bin` symlinks are on PATH — true both
 * for the registry package (docs-search-mcp) and the git-url one (mcp-write-safe), since both just
 * declare a `bin` field in their package.json the same way. */
export function resolvePackageBin(packageName: string): string {
  const pkgJsonPath = require.resolve(`${packageName}/package.json`)
  const pkg = require(pkgJsonPath) as { bin?: string | Record<string, string> }
  const binField = pkg.bin
  const relative = typeof binField === 'string' ? binField : binField?.[packageName]
  if (!relative) throw new Error(`${packageName} has no "bin" entry named "${packageName}" in its package.json`)
  return join(dirname(pkgJsonPath), relative)
}
