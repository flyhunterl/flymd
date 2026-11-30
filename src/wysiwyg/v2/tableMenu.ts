export type WysiwygTableCommands = {
  insertRowBefore(): boolean
  insertRowAfter(): boolean
  insertColumnBefore(): boolean
  insertColumnAfter(): boolean
}

export function createWysiwygTableCommands(
  target: HTMLElement | null,
  active: boolean,
  commands: WysiwygTableCommands,
): WysiwygTableCommands | undefined {
  if (!active || !target?.closest?.('td,th')) return undefined
  return commands
}
