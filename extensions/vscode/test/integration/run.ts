/**
 * Launches a real VS Code as an Extension Development Host on a fresh copy of
 * demo_msx1 and runs `suite.ts` inside it.
 *
 *   npm run build && node esbuild.mjs --tests && node dist-test/run-integration.js
 *
 * Uses the installed VS Code (VSCODE_EXECUTABLE overrides) with its own
 * user-data and extensions folders, so the owner's profile is untouched and no
 * other extension loads.
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { runTests } from '@vscode/test-electron'

async function main(): Promise<void> {
  const extensionRoot = resolve(__dirname, '..')
  const repo = resolve(extensionRoot, '..', '..')
  const work = join(extensionRoot, '.work', 'integration')
  const workspace = join(work, 'demo_msx1')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  cpSync(join(repo, 'demo_msx1'), workspace, { recursive: true, filter: (src) => !/[\\/](out|emul)$/.test(src) })

  const msxgl = process.env.MSXGL_PATH ?? join(process.env.HOME ?? '', 'Development', 'MSX', 'MSXgl')
  const hex2bin = process.env.MSXDEVSTUDIO_HEX2BIN ?? join(extensionRoot, '.native', 'bin', 'MSXhex')
  mkdirSync(join(workspace, '.vscode'), { recursive: true })
  writeFileSync(
    join(workspace, '.vscode', 'settings.json'),
    JSON.stringify(
      {
        'msxdevstudio.msxglPath': msxgl,
        'msxdevstudio.hex2binPath': hex2bin,
        'workbench.editor.enablePreview': false,
        'files.autoSave': 'off',
        'git.enabled': false,
        // The MCP test client runs inside the extension host, where VS Code's proxy
        // resolution for fetch delayed the first request by ~30 s. External agents are unaffected.
        'http.proxySupport': 'off'
      },
      null,
      2
    )
  )

  const executable =
    process.env.VSCODE_EXECUTABLE ?? (existsSync('/Applications/Visual Studio Code.app/Contents/MacOS/Code') ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : undefined)
  await runTests({
    ...(executable ? { vscodeExecutablePath: executable } : {}),
    extensionDevelopmentPath: extensionRoot,
    extensionTestsPath: join(extensionRoot, 'dist-test', 'suite.js'),
    launchArgs: [
      workspace,
      '--user-data-dir',
      join(work, 'user-data'),
      '--extensions-dir',
      join(work, 'extensions'),
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes'
    ],
    extensionTestsEnv: { MSXDEVSTUDIO_LOG: join(work, 'extension.log'), ...(process.env.MSXDEVSTUDIO_GREP ? { MSXDEVSTUDIO_GREP: process.env.MSXDEVSTUDIO_GREP } : {}), MSXDEVSTUDIO_TEST_WORKSPACE: workspace, MSXDEVSTUDIO_EVIDENCE: join(extensionRoot, 'evidence', 'raw') }
  })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
