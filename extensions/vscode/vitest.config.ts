import { defineConfig } from 'vitest/config'

// Unit tests for the VS Code-free core (`src/core`). Host behaviour that needs a
// real VS Code (documents, undo, webviews, MCP over the extension's services) is
// covered by `test/integration`, which runs inside an Extension Development Host.
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 120000
  }
})
