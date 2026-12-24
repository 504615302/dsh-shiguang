import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempDisposableSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('桌面安装无 DSH_PROFILE_DIR 时保存并重载，配置间隔离', async t => {
  const temp = mkdtempDisposableSync(join(tmpdir(), 'sg-desktop-'))
  t.after(() => temp.remove())
  delete process.env.DSH_PROFILE_DIR
  async function loadPlugin(name, version) {
    const root = join(temp.path, 'profiles', name)
    const dir = join(temp.path, 'linked-source', name)
    mkdirSync(root, { recursive: true })
    mkdirSync(dir, { recursive: true })
    for (const file of ['cordis.yml','cordis.patch.yml']) writeFileSync(join(root,file),'[]')
    const entry = join(dir,'index.mjs')
    copyFileSync(new URL('./index.js',import.meta.url), entry)
    const mod = await import(pathToFileURL(entry).href + '?v=' + version)
    let call
    mod.apply({
      inject(deps,ready){
        assert.deepEqual(deps,['connection','webServer'])
        ready({get:key=>key==='profileContext'?{dir:root}:undefined,connection:{rpc:{handle(_,fn){call=fn}}}})
      },
    })
    return input => call('notes',input,new AbortController().signal,{principal:{kind:'owner'}})
  }
  const rpc = await loadPlugin('desktop',1)
  const stamp = new Date().toISOString()
  const notes = [{id:'one',content:'你好',date:'2026-12-24',createdAt:stamp,updatedAt:stamp,isFavorite:false,deletedAt:null}]
  const saved = await rpc({action:'save',revision:0,notes})
  assert.equal(saved.ok,true)
  assert.ok(existsSync(join(temp.path,'profiles/desktop/data/dsh-shiguang/notes.sqlite')))
  assert.deepEqual(await (await loadPlugin('desktop',2))({action:'load'}),saved)
  assert.deepEqual((await (await loadPlugin('web',1))({action:'load'})).value.notes,[])
})
