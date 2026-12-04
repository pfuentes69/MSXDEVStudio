import { describe, expect, it } from 'vitest'
import { MSX_MACHINES } from '../../../../src/shared/msxgl-consts'
import { templateLabel } from '../../src/core/new-project'

describe("New MSX Project's machine picker", () => {
  it('names the template createProject copies: MSX1 for every machine range that includes MSX1', () => {
    const labels = Object.fromEntries(MSX_MACHINES.map((m) => [m.value, templateLabel(m.value)]))
    expect(labels).toEqual({
      '1': 'MSXgl MSX1 template',
      '2': 'MSXgl MSX2 template',
      '2P': 'MSXgl MSX2 template',
      TR: 'MSXgl MSX2 template',
      '12': 'MSXgl MSX1 template',
      '22P': 'MSXgl MSX2 template',
      '122P': 'MSXgl MSX1 template',
      '2K': 'MSXgl MSX2 template',
      '0': 'MSXgl MSX2 template'
    })
  })
})
