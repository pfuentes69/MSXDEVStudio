/**
 * New MSX Project's answers that need no VS Code: what the machine picker says
 * about each machine. The template is the desktop's own choice
 * (`templateDirFor`, which `createProject` copies from), so the label cannot
 * name a different one.
 */

import { templateDirFor } from '../../../../src/main/services/project'

/** The MSXgl template `createProject` copies for a machine, as the picker names it. */
export function templateLabel(machine: string): string {
  return templateDirFor(machine) === 'template' ? 'MSXgl MSX1 template' : 'MSXgl MSX2 template'
}
