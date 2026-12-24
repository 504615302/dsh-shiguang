import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempDisposableSync,readdirSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const stamp = new Date().toISOString()
const note = id => ({id,content:'你好 '+id,date:'2026-12-24',createdAt:stamp,updatedAt:stamp,isFavorite:false,deletedAt:null})
const load = {action:'load'}
function fixture(t){
  const profile=mkdtempDisposableSync(join(tmpdir(),'sg-fallback-'))
  t.after(()=>profile.remove())
  const run=(sqlite,input)=>JSON.parse(execFileSync(process.execPath,[...(sqlite?[]:['--no-experimental-sqlite']),'--input-type=module','-e',`
    import {apply} from './index.js'
    let handler
    apply({inject(_,ready){ready({get:()=>({dir:process.argv[1]}),connection:{rpc:{handle(_,fn){handler=fn}}}})}})
    console.log(JSON.stringify(await handler('notes',JSON.parse(process.argv[2]),new AbortController().signal,{principal:{kind:'owner'}})))
  `,profile.path,JSON.stringify(input)],{cwd:import.meta.dirname,encoding:'utf8'}))
  return {run,dir:join(profile.path,'data','dsh-shiguang')}
}
test('无 SQLite 时跨进程保存，拒绝旧版本，恢复后迁移且保留备份',t=>{
  const {run,dir}=fixture(t)
  assert.equal(run(false,load).value.mode,'json')
  const save={action:'save',mode:'json',revision:0,notes:[note('a')]}
  assert.equal(run(false,save).ok,true)
  assert.equal(run(false,save).error.code,'REVISION_CONFLICT')
  assert.deepEqual(run(false,load).value.notes,save.notes)
  assert.deepEqual(run(true,load).value.notes,save.notes)
  assert.ok(readdirSync(dir).some(f=>f.endsWith('.bak')))
  assert.equal(run(true,{...save,revision:1}).error.code,'REVISION_CONFLICT')
  assert.equal(run(false,load).value.mode,'pending')
  assert.equal(run(false,{...save,mode:'pending',notes:[note('b')]}).ok,true)
  assert.deepEqual(run(true,load).value.notes,[note('a'),note('b')])
})
test('JSON 损坏或同 ID 冲突时保留原始数据',t=>{
  const {run,dir}=fixture(t)
  assert.ok(run(true,{action:'save',revision:0,notes:[note('a')]}).ok)
  const json=join(dir,'notes.json')
  writeFileSync(json,'{')
  assert.equal(run(false,load).error.code,'STORAGE_ERROR')
  assert.equal(readFileSync(json,'utf8'),'{')
  const conflict=JSON.stringify({revision:1,notes:[{...note('a'),content:'不同'}]})
  writeFileSync(json,conflict)
  assert.equal(run(true,load).error.code,'STORAGE_ERROR')
  assert.equal(readFileSync(json,'utf8'),conflict)
})
