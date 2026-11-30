import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { JSDOM } from 'jsdom'

const imePatchPath = new URL('../src/imePatch.ts', import.meta.url)
const imePatchSource = readFileSync(imePatchPath, 'utf8')
const imePatchCode = ts.transpileModule(imePatchSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const editorInputPath = new URL('../src/core/editorInput.ts', import.meta.url)
const editorInputSource = readFileSync(editorInputPath, 'utf8')
const editorInputCode = ts.transpileModule(editorInputSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const editorInputModule = { exports: {} }
vm.runInNewContext(editorInputCode, editorInputModule, { filename: fileURLToPath(editorInputPath) })
const headingIdsPath = new URL('../src/core/headingIds.ts', import.meta.url)
const headingIdsSource = readFileSync(headingIdsPath, 'utf8')
const headingIdsCode = ts.transpileModule(headingIdsSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const headingIdsModule = { exports: {} }
vm.runInNewContext(headingIdsCode, headingIdsModule, { filename: fileURLToPath(headingIdsPath) })

function loadImePatch(dom) {
  const sandbox = {
    exports: {},
    require: (id) => {
      if (id === './core/symbolAutoCompletion') return { getSymbolAutoCompletionEnabled: () => true }
      if (id === './core/editorInput') return editorInputModule.exports
      throw new Error(`Unexpected import: ${id}`)
    },
    window: dom.window,
    document: dom.window.document,
    console,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(imePatchCode, sandbox, { filename: fileURLToPath(imePatchPath) })
}

function inputCharacter(dom, editor, data, inputType = 'insertText') {
  const beforeInput = new dom.window.InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    inputType,
    data,
  })
  editor.dispatchEvent(beforeInput)
  if (beforeInput.defaultPrevented) return false

  const start = editor.selectionStart
  const end = editor.selectionEnd
  editor.setRangeText(data, start, end, 'end')
  editor.dispatchEvent(new dom.window.InputEvent('input', {
    bubbles: true,
    inputType,
    data,
  }))
  return true
}

test('typing a matching Latin character before existing text preserves both characters', () => {
  const dom = new JSDOM('<textarea id="editor"></textarea>')
  const editor = dom.window.document.getElementById('editor')
  loadImePatch(dom)

  editor.value = "don't"
  editor.setSelectionRange(0, 0)
  for (const char of 'send') assert.equal(inputCharacter(dom, editor, char), true)

  assert.equal(editor.value, "senddon't")
  dom.window.close()
})

test('typing the same Chinese character before a heading preserves both characters', () => {
  const dom = new JSDOM('<textarea id="editor"></textarea>')
  const editor = dom.window.document.getElementById('editor')
  loadImePatch(dom)

  editor.value = '别这样子'
  editor.setSelectionRange(0, 0)
  assert.equal(inputCharacter(dom, editor, '别'), true)

  assert.equal(editor.value, '别别这样子')
  dom.window.close()
})

test('existing auto-pair closers can still be skipped', () => {
  const dom = new JSDOM('<textarea id="editor"></textarea>')
  const editor = dom.window.document.getElementById('editor')
  loadImePatch(dom)

  editor.value = '(text)'
  editor.setSelectionRange(5, 5)
  assert.equal(inputCharacter(dom, editor, ')'), false)
  assert.equal(editor.value, '(text)')
  assert.equal(editor.selectionStart, 6)
  dom.window.close()
})

test('duplicate heading titles receive unique navigation ids', () => {
  const dom = new JSDOM('<div id="body"><h1>重复标题</h1><h2>重复标题</h2></div>')
  const body = dom.window.document.getElementById('body')
  const { ensurePreviewHeadingIds, findPreviewHeadingById } = headingIdsModule.exports

  ensurePreviewHeadingIds(body)

  const headings = Array.from(body.querySelectorAll('h1,h2'))
  assert.deepEqual(headings.map((heading) => heading.id), ['重复标题', '重复标题-1'])
  assert.equal(findPreviewHeadingById(body, '重复标题-1'), headings[1])
  dom.window.close()
})

test('heading lookup stays inside the active document body', () => {
  const dom = new JSDOM('<h1 id="same">Hidden tab</h1><div id="body"><h1 id="same">Current tab</h1></div>')
  const body = dom.window.document.getElementById('body')
  const currentHeading = body.querySelector('h1')
  const { findPreviewHeadingById } = headingIdsModule.exports

  assert.equal(findPreviewHeadingById(body, 'same'), currentHeading)
  dom.window.close()
})
