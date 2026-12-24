import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { apply, inject } from './index.js'

const time = '2024-02-29T22:43:00.000Z'
const note = { id: 'one', date: '2024-02-29', content: '雨后\n🌿', createdAt: time,
  updatedAt: time, isFavorite: false, deletedAt: null }
const load = { action: 'load' }
const save = (revision, notes) => ({ action: 'save', revision, notes })

function fixture(t) {
  const profile = mkdtempDisposableSync(join(tmpdir(), 'shiguang-'))
  const previous = process.env.DSH_PROFILE_DIR
  process.env.DSH_PROFILE_DIR = profile.path
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previous
    profile.remove()
  })
  let handler
  assert.deepEqual(inject, ['connection'])
  apply({
    inject(deps, ready) {
      assert.deepEqual(deps, ['connection', 'webServer'])
      ready({
        get(key) { return key === 'profileContext' ? { dir: profile.path } : undefined },
        connection: { rpc: { handle(channel, run) {
          assert.equal(channel, '/dsh-shiguang')
          handler = run
          return async () => { handler = undefined }
        } } },
      })
    },
  })
  t.after(async () => { assert.equal((await handler('other')).error.code, 'NOT_FOUND') })
  return (input, kind = 'owner', signal = new AbortController().signal) =>
    handler('notes', input, signal, { principal: { kind } })
}

test('SQLite persists full notes across connections and rejects stale writes', async t => {
  const rpc = fixture(t)
  assert.deepEqual(await rpc(load), { ok: true, value: { revision: 0, notes: [] } })
  const notes = [note, { ...note, id: 'two', isFavorite: true, deletedAt: time }]
  const first = await rpc(save(0, notes))
  assert.deepEqual(first, { ok: true, value: { revision: 1, notes } })
  assert.equal((await rpc(save(0, []))).error.code, 'REVISION_CONFLICT')
  assert.deepEqual(await rpc(load), first)
  assert.deepEqual(await rpc(save(1, [])), { ok: true, value: { revision: 2, notes: [] } })
})

test('bad backups, unknown actions and missing revisions cannot replace data', async t => {
  const rpc = fixture(t)
  const first = await rpc(save(0, [note]))
  for (const patch of [{ id: 'one' }, { date: '2025-02-29' }, { createdAt: 'today' },
    { updatedAt: '2025-02-30T00:00:00Z' }, { deletedAt: false }, { content: ' ' },
    { isFavorite: 1 }, { extra: true }]) {
    const result = await rpc(save(1, [note, { ...note, id: 'two', ...patch }]))
    assert.equal(result.error.code, 'INVALID_INPUT')
  }
  for (const input of [null, {}, save(undefined, []), save(1, {}), save(1, [null])]) {
    assert.equal((await rpc(input)).error.code, 'INVALID_INPUT')
  }
  assert.deepEqual(await rpc(load), first)
})

test('only owner may access notes; cancelled writes do not commit', async t => {
  const rpc = fixture(t)
  assert.equal((await rpc(load, 'guest')).error.code, 'FORBIDDEN')
  assert.equal((await rpc(save(0, [note]), 'guest')).error.code, 'FORBIDDEN')
  assert.equal((await rpc(save(0, [note]), 'owner', AbortSignal.abort())).error.code, 'CANCELLED')
  assert.equal((await rpc(load)).value.revision, 0)
})

test('corrupt snapshot is not silently reset on load or save', async t => {
  const rpc = fixture(t)
  await rpc(load)
  const db = new DatabaseSync(join(process.env.DSH_PROFILE_DIR, 'data', 'dsh-shiguang', 'notes.sqlite'))
  try { db.exec(`UPDATE notebook SET notes = '[{}]'`) } finally { db.close() }
  assert.equal((await rpc(load)).error.code, 'STORAGE_ERROR')
  assert.equal((await rpc(save(0, []))).error.code, 'STORAGE_ERROR')
})
