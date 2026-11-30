import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

function transpile(source) {
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
}

function loadCommonJs(code, filename, globals = {}) {
  const sandbox = { exports: {}, ...globals }
  vm.runInNewContext(code, sandbox, { filename })
  return sandbox.exports
}

const pathComparePath = new URL('../src/core/pathCompare.ts', import.meta.url)
const pathCompare = loadCommonJs(
  transpile(readFileSync(pathComparePath, 'utf8')),
  fileURLToPath(pathComparePath),
)

test('persisted Windows libraries match paths from either slash style', () => {
  const root = 'C:/Users/Example/.dsh'
  const openedPath = String.raw`C:\Users\Example\.dsh\AGENTS.md`

  assert.equal(pathCompare.isPathInside(root, openedPath), true)
  assert.equal(pathCompare.samePathLoose(root, String.raw`C:\Users\Example\.dsh`), true)
  assert.equal(pathCompare.isPathInside(root, 'C:/Users/Example/.dsh-other/AGENTS.md'), false)
})

test('directory listing bounds recursive probes and keeps unprobed folders visible', async () => {
  const root = 'C:/library'
  let readDirCalls = 0
  const children = Array.from({ length: 140 }, (_, index) => ({
    name: `folder-${index}`,
    path: `${root}/folder-${index}`,
    isDirectory: true,
  }))
  const fsApi = {
    readDir: async (path) => {
      readDirCalls++
      if (path === root) return [...children, { name: 'note.md', path: `${root}/note.md`, isDirectory: false }]
      if (path === `${root}/folder-0`) return [{ name: 'nested.md', path: `${path}/nested.md`, isDirectory: false }]
      return []
    },
    stat: async () => { throw new Error('Unexpected stat call') },
    mkdir: async () => {}, rename: async () => {}, remove: async () => {},
    exists: async () => false, writeTextFile: async () => {}, writeFile: async () => {},
    readFile: async () => new Uint8Array(), watch: async () => () => {},
  }
  const fileTreePath = new URL('../src/fileTree.ts', import.meta.url)
  const source = `${readFileSync(fileTreePath, 'utf8')}\nexport { listDir, isRelevantWatchEvent };`
  const fileTree = loadCommonJs(transpile(source), fileURLToPath(fileTreePath), {
    require(id) {
      if (id === '@tauri-apps/plugin-fs') return fsApi
      if (id === './i18n') return { t: (key) => key }
      if (id === './core/pathCompare') return pathCompare
      throw new Error(`Unexpected import: ${id}`)
    },
    window: {},
  })

  const entries = await fileTree.listDir(root, root)

  assert.equal(readDirCalls, 129)
  assert.equal(entries.filter((entry) => entry.isDir).length, 13)
  assert.equal(entries.some((entry) => entry.name === 'folder-0'), true)
  assert.equal(entries.some((entry) => entry.name === 'folder-139'), true)
  assert.equal(entries.some((entry) => entry.name === 'note.md'), true)
})

test('changes under ignored cache directories do not schedule a full tree refresh', () => {
  const fileTreePath = new URL('../src/fileTree.ts', import.meta.url)
  const source = `${readFileSync(fileTreePath, 'utf8')}\nexport { isRelevantWatchEvent };`
  const fileTree = loadCommonJs(transpile(source), fileURLToPath(fileTreePath), {
    require(id) {
      if (id === '@tauri-apps/plugin-fs') return {}
      if (id === './i18n') return { t: (key) => key }
      if (id === './core/pathCompare') return pathCompare
      throw new Error(`Unexpected import: ${id}`)
    },
    window: {},
  })

  assert.equal(fileTree.isRelevantWatchEvent({ type: { modify: {} }, paths: ['C:/library/.git/objects/pack.bin'] }), false)
  assert.equal(fileTree.isRelevantWatchEvent({ type: { modify: {} }, paths: ['C:/library/docs/note.md'] }), true)
})
