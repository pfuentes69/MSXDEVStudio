// Builds the R1 spike's webview: the desktop app's own Vue editors (SFCs,
// Pinia, their stores and sessions) for a VS Code webview. Vite rather than
// esbuild because esbuild cannot compile `.vue` files; the plugin is the
// desktop renderer's own (@vitejs/plugin-vue from the root node_modules).
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * Lists the node_modules folders this bundle contains (dist/vue/packages.json),
 * so esbuild.mjs's THIRD-PARTY-NOTICES.md covers Vue, Pinia and the icon font.
 */
function bundledPackages(): Plugin {
  return {
    name: 'bundled-packages',
    apply: 'build',
    writeBundle(options, bundle) {
      const dirs = new Set<string>()
      const add = (id: string): void => {
        const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'))
        if (match) dirs.add(match[1])
      }
      for (const id of this.getModuleIds()) add(id)
      // Assets (the icon font) are not modules: their source names say where they came from.
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset') for (const name of output.originalFileNames) add(resolve(name))
      }
      writeFileSync(resolve(options.dir ?? 'dist/vue', 'packages.json'), `${JSON.stringify([...dirs].sort(), null, 2)}\n`)
    }
  }
}

export default defineConfig({
  root: resolve(__dirname),
  // Relative URLs, so the fonts the stylesheet names resolve beside it under
  // the webview's resource origin.
  base: './',
  plugins: [vue(), bundledPackages()],
  logLevel: 'warn',
  build: {
    outDir: 'dist/vue',
    emptyOutDir: true,
    sourcemap: true,
    // The webview loads one module script and one stylesheet, by fixed names.
    cssCodeSplit: false,
    target: 'es2022',
    rollupOptions: {
      // One entry per editor; what they share (Vue, Pinia, the stores) lands in chunks/.
      input: {
        sprite: resolve(__dirname, 'src/webview-vue/sprite.ts'),
        tiles: resolve(__dirname, 'src/webview-vue/tiles.ts'),
        map: resolve(__dirname, 'src/webview-vue/map.ts'),
        poses: resolve(__dirname, 'src/webview-vue/poses.ts'),
        sfx: resolve(__dirname, 'src/webview-vue/sfx.ts'),
        music: resolve(__dirname, 'src/webview-vue/music.ts'),
        screen: resolve(__dirname, 'src/webview-vue/screen.ts'),
        world: resolve(__dirname, 'src/webview-vue/world.ts'),
        swsprites: resolve(__dirname, 'src/webview-vue/swsprites.ts'),
        btiles: resolve(__dirname, 'src/webview-vue/btiles.ts'),
        metab: resolve(__dirname, 'src/webview-vue/metab.ts'),
        // Not editors: the desktop Resources panel's two import dialogs, each in a panel of its own.
        'import-image': resolve(__dirname, 'src/webview-vue/import-image.ts'),
        'import-sheet': resolve(__dirname, 'src/webview-vue/import-sheet.ts')
      },
      output: {
        format: 'es',
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (asset) => (asset.names?.some((name) => name.endsWith('.css')) ? 'editor.css' : 'assets/[name]-[hash][extname]')
      }
    }
  },
  worker: { format: 'es' }
})
