import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import React from 'react'
import {act,create} from 'react-test-renderer'
import {apply} from './index.js'
import {mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('面板 → RPC → SQLite：输入、补录、日历、删除与恢复',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'sg-ui-'))
  t.after(()=>dir.remove())
  process.env.DSH_PROFILE_DIR=dir.path
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  let handler,plugin,ui,dict
  const slots={}
  const effect=f=>f()
  const routes=new Map([['/api',null]])
  apply({inject(deps,ready){assert.deepEqual(deps,['connection','webServer']);ready({get:()=>({dir:dir.path}),connection:{rpc:{handle(path,fn){assert.ok(!routes.has(path));routes.set(path,fn)}}}})}})
  globalThis.window={__ModuleLoader__:{load(mod){plugin=mod.factory(createRequire(import.meta.url))}}}
  await import('./client.js')
  plugin.apply({effect,locale:{register(_,lang,d){if(lang==='zh')dict=d},bind:()=>k=>dict[k]},
    slots:{inject:(_,fn)=>fn(),register:(meta,component)=>{slots[meta.name]=component}},
    connection:{rpc:{call(channel,key,payload){
      assert.equal(channel,'/dsh-shiguang');assert.equal(key,'notes')
      handler=routes.get(channel)
      return handler(key,payload,new AbortController().signal,{principal:{kind:'owner'}})
    }}}})
  await act(async()=>{ui=create(React.createElement(slots.main))})
  const box=()=>ui.root.findByType('textarea').props
  const type=value=>act(async()=>box().onChange({target:{value}}))
  const enter=(isComposing=false,shiftKey=false)=>act(async()=>box().onKeyDown({key:'Enter',shiftKey,nativeEvent:{isComposing},preventDefault(){}}))
  const click=text=>act(async()=>ui.root.findAllByType('button').find(b=>b.children[0]===text).props.onClick())
  const count=()=>ui.root.findAllByType('article').length
  await type('  ');await enter();assert.equal(count(),0)
  await type('你好 #生活');await enter(true);await enter(false,true);assert.equal(count(),0)
  await enter();assert.equal(box().value,'');await type('第二条');await enter();assert.equal(count(),2)
  await act(async()=>ui.root.findByProps({type:'date'}).props.onChange({target:{value:'2024-02-29'}}))
  await type('补录');await enter();assert.equal(count(),1)
  await click('28');assert.equal(count(),0);await click('29');assert.equal(count(),1)
  await click('删除');assert.equal(count(),0);await click('回收站');await click('恢复');await click('全部');assert.equal(count(),3)
  await click('#生活');assert.equal(count(),1)
  await act(async()=>ui.unmount())
})
