/**
 * The VSIX carries every runtime file the webview builds emit.
 *
 * `.vscodeignore` is an allow-list, and the integration tests run from the
 * source folder, so a file left out of the package (an on-demand chunk the
 * sheet-import dialog loads, say) fails only once installed. This compares
 * what `vsce ls` would package with what `dist/vue` holds.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const VUE = join(ROOT, 'dist/vue')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

/** What `vsce ls` would package. */
function packaged(): Set<string> {
  return new Set(
    execFileSync(join(ROOT, 'node_modules/.bin/vsce'), ['ls', '--no-dependencies'], { cwd: ROOT, encoding: 'utf-8' })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  )
}

describe('the VSIX', () => {
  it('includes the icons and the changelog the manifest and the Extensions view use', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')) as {
      icon: string
      contributes: { viewsContainers: Record<string, { icon: string }[]> }
    }
    const named = [manifest.icon, ...Object.values(manifest.contributes.viewsContainers).flat().map((container) => container.icon), 'CHANGELOG.md']
    for (const path of named) expect(existsSync(join(ROOT, path)), path).toBe(true)
    const files = packaged()
    expect(named.filter((path) => !files.has(path))).toEqual([])
  }, 60000)

  it.skipIf(!existsSync(VUE))('includes every runtime file of the Vue webview build', () => {
    const inVsix = packaged()
    const runtime = files(VUE)
      .map((path) => relative(ROOT, path).split('\\').join('/'))
      // Source maps and the build's own package list are build output, not runtime.
      .filter((path) => !path.endsWith('.map') && !path.endsWith('packages.json'))
    expect(runtime.length).toBeGreaterThan(0)
    expect(runtime.filter((path) => !inVsix.has(path))).toEqual([])
  }, 60000)
})
