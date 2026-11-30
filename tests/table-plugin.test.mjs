import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { JSDOM } from 'jsdom'
import { EditorState, TextSelection } from 'prosemirror-state'
import { Schema } from 'prosemirror-model'
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  tableNodes,
} from 'prosemirror-tables'

const { activate, deactivate } = await import(new URL('../public/plugins/markdown-table/main.js', import.meta.url))
const tableMenuPath = new URL('../src/wysiwyg/v2/tableMenu.ts', import.meta.url)
const tableMenuSource = readFileSync(tableMenuPath, 'utf8')
const tableMenuCode = ts.transpileModule(tableMenuSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const tableMenuModule = { exports: {} }
vm.runInNewContext(tableMenuCode, tableMenuModule, { filename: fileURLToPath(tableMenuPath) })

function makeTableState() {
  const schema = new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: { content: 'text*', group: 'block' },
      text: { group: 'inline' },
      ...tableNodes({ tableGroup: 'block', cellContent: 'paragraph+' }),
    },
    marks: {},
  })
  const paragraph = (text = '') => schema.node('paragraph', null, text ? schema.text(text) : undefined)
  const row = (left, right, header = false) => schema.node('table_row', null, [
    schema.node(header ? 'table_header' : 'table_cell', null, paragraph(left)),
    schema.node(header ? 'table_header' : 'table_cell', null, paragraph(right)),
  ])
  const table = schema.node('table', null, [row('H1', 'H2', true), row('A', 'B')])
  const doc = schema.node('doc', null, [paragraph('before'), table, paragraph('after')])
  let cellPos = -1
  doc.descendants((node, pos) => {
    if (node.type.name === 'table_cell' && cellPos < 0) {
      cellPos = pos + 2
      return false
    }
  })
  return {
    schema,
    doc,
    table: doc.child(1),
    selection: TextSelection.create(doc, cellPos),
    outsideSelection: TextSelection.create(doc, 1),
  }
}

function runTableCommand(command) {
  const fixture = makeTableState()
  const state = EditorState.create({ doc: fixture.doc, selection: fixture.selection })
  let transaction = null
  const handled = command(state, (tr) => { transaction = tr })
  return { handled, transaction }
}

test('plugin adds scoped row/column context menus and dispatches host actions', () => {
  const contextItems = []
  const context = {
    addMenuItem() {},
    addContextMenuItem(config) { contextItems.push(config) },
  }
  activate(context)

  const rowMenu = contextItems.find((item) => item.icon === '↕️')
  const columnMenu = contextItems.find((item) => item.icon === '↔️')
  const calls = []
  const tableContext = {
    mode: 'wysiwyg',
    wysiwygTableCommands: {
      insertRowBefore: () => calls.push('row-before'),
      insertRowAfter: () => calls.push('row-after'),
      insertColumnBefore: () => calls.push('column-before'),
      insertColumnAfter: () => calls.push('column-after'),
    },
  }

  assert.equal(rowMenu.scope, 'table')
  assert.equal(columnMenu.scope, 'table')
  assert.equal(rowMenu.condition(tableContext), true)
  assert.equal(rowMenu.condition({ mode: 'edit' }), false)
  rowMenu.children[0].onClick(tableContext)
  rowMenu.children[1].onClick(tableContext)
  columnMenu.children[0].onClick(tableContext)
  columnMenu.children[1].onClick(tableContext)
  assert.deepEqual(calls, ['row-before', 'row-after', 'column-before', 'column-after'])

  deactivate()
})

test('host exposes table commands only for active WYSIWYG table cells', () => {
  const dom = new JSDOM('<div><p>text</p><table><tr><td>cell</td></tr></table></div>')
  const root = dom.window.document.querySelector('div')
  const paragraph = root.querySelector('p')
  const cell = root.querySelector('td')
  const commands = {
    insertRowBefore: () => true,
    insertRowAfter: () => true,
    insertColumnBefore: () => true,
    insertColumnAfter: () => true,
  }
  const { createWysiwygTableCommands } = tableMenuModule.exports

  assert.equal(createWysiwygTableCommands(cell, true, commands), commands)
  assert.equal(createWysiwygTableCommands(paragraph, true, commands), undefined)
  assert.equal(createWysiwygTableCommands(cell, false, commands), undefined)
  dom.window.close()
})

test('ProseMirror insert commands add table rows and columns around the selected cell', () => {
  for (const [command, expectedRows, expectedColumns, expectedCells] of [
    [addRowBefore, 3, 2, [['H1', 'H2'], ['', ''], ['A', 'B']]],
    [addRowAfter, 3, 2, [['H1', 'H2'], ['A', 'B'], ['', '']]],
    [addColumnBefore, 2, 3, [['', 'H1', 'H2'], ['', 'A', 'B']]],
    [addColumnAfter, 2, 3, [['H1', '', 'H2'], ['A', '', 'B']]],
  ]) {
    const { handled, transaction } = runTableCommand(command)
    assert.equal(handled, true)
    assert.ok(transaction)
    const table = transaction.doc.child(1)
    assert.equal(table.childCount, expectedRows)
    for (let index = 0; index < table.childCount; index++) {
      assert.equal(table.child(index).childCount, expectedColumns)
    }
    const cells = Array.from({ length: table.childCount }, (_, rowIndex) =>
      Array.from({ length: table.child(rowIndex).childCount }, (_, cellIndex) =>
        table.child(rowIndex).child(cellIndex).textContent,
      ),
    )
    assert.deepEqual(cells, expectedCells)
  }
})

test('ProseMirror insert commands do nothing when the selection is outside a table', () => {
  const fixture = makeTableState()
  const state = EditorState.create({ doc: fixture.doc, selection: fixture.outsideSelection })
  for (const command of [addRowBefore, addRowAfter, addColumnBefore, addColumnAfter]) {
    assert.equal(command(state, () => assert.fail('unexpected table transaction')), false)
  }
})

test('right-clicking a table hides unrelated menus but preserves ordinary menus elsewhere', async () => {
  const contextMenusPath = new URL('../src/ui/contextMenus.ts', import.meta.url)
  const source = `${readFileSync(contextMenusPath, 'utf8')}\nexport { showContextMenu };`
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost' })
  const sandbox = {
    exports: {},
    require(id) {
      if (id === '../utils/escape') return { escapeAttrValue: (value) => String(value) }
      if (id === '../extensions/pluginMenuConfig') return { getPluginMenuVisibility: () => ({ contextMenu: true }) }
      if (id === './menuManager') return { registerMenuCloser() {}, closeAllMenus() {} }
      throw new Error(`Unexpected import: ${id}`)
    },
    document: dom.window.document,
    window: dom.window,
    localStorage: dom.window.localStorage,
    requestAnimationFrame: (callback) => callback(),
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, sandbox, { filename: fileURLToPath(contextMenusPath) })

  const pluginItems = [
    { pluginId: 'markdown-table', config: { label: 'Insert table', scope: 'table' } },
    { pluginId: 'markdown-table', config: { label: 'Insert row', scope: 'table', condition: (ctx) => !!ctx.wysiwygTableCommands } },
    { pluginId: 'other-plugin', config: { label: 'Unrelated plugin action' } },
  ]
  const tableContext = { mode: 'wysiwyg', wysiwygTableCommands: {} }
  await sandbox.exports.showContextMenu(20, 20, tableContext, {
    pluginItems,
    buildBuiltinItems: async (ctx) => ctx.wysiwygTableCommands
      ? [{ label: 'Delete row' }, { label: 'Delete column' }]
      : [{ label: 'Paste plain text' }],
  })
  const tableMenuText = dom.window.document.querySelector('.flymd-context-menu').textContent
  assert.match(tableMenuText, /Insert table/)
  assert.match(tableMenuText, /Insert row/)
  assert.match(tableMenuText, /Delete row/)
  assert.doesNotMatch(tableMenuText, /Unrelated plugin action|Paste plain text/)

  await sandbox.exports.showContextMenu(20, 20, { mode: 'edit' }, {
    pluginItems,
    buildBuiltinItems: async () => [{ label: 'Paste plain text' }],
  })
  const editorMenuText = dom.window.document.querySelector('.flymd-context-menu').textContent
  assert.match(editorMenuText, /Unrelated plugin action/)
  assert.match(editorMenuText, /Paste plain text/)
  assert.doesNotMatch(editorMenuText, /Insert row/)

  dom.window.close()
})
