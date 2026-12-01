/** Mocha entry point inside the Extension Development Host. */
import Mocha from 'mocha'
import { defineTests } from './tests'

export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'bdd', timeout: 180000, color: false, reporter: 'spec', ...(process.env.MSXDEVSTUDIO_GREP ? { grep: process.env.MSXDEVSTUDIO_GREP } : {}) })
  mocha.suite.emit('pre-require', globalThis, 'integration', mocha)
  defineTests()
  return new Promise((resolve, reject) => {
    mocha.run((failures) => (failures ? reject(new Error(`${failures} integration test(s) failed`)) : resolve()))
  })
}
