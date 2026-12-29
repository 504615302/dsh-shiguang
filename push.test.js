import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {apply,dailyPush} from './index.js'

const signal=new AbortController().signal, peer={principal:{kind:'owner'}}
const bots=[{botId:'bot_weixin',channel:'weixin'}]
const targets=[{targetId:'me',name:'我',kind:'user'}]
const config={enabled:true,time:'18:00',tags:['#工作','#待办'],botId:'bot_weixin',targetId:'me'}

test('DSH-IM 推送：仅 owner、默认关闭、校验机器人与目标、精确标签、跨重载去重、无内容跳过',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'sg-push-'));t.after(()=>dir.remove());process.env.DSH_PROFILE_DIR=dir.path
  const sent=[]
  const dshIm={
    listBots:async()=>bots,
    listTargets:async id=>id==='bot_weixin'?targets:[],
    send:async(b,targetId,text)=>{sent.push([b,targetId,text]);return {sent:true}},
  }
  let call
  const scope={get:k=>k==='profileContext'?{dir:dir.path}:{},dshIm,connection:{rpc:{handle:(_,fn)=>{call=fn}}}}
  apply({inject:(_,fn)=>fn(scope)})
  const rpc=input=>call('notes',input,signal,peer), tick=d=>dailyPush(scope,()=>dshIm).tick(new Date(2026,11,d,18,0),signal)
  const first=await rpc({action:'pushGet'})
  assert.equal(first.value.config.enabled,false);assert.equal(first.value.available,true)
  assert.deepEqual(first.value.bots,bots);assert.deepEqual(first.value.targetsByBot,{bot_weixin:targets})
  assert.equal((await rpc({action:'pushSave',config:{...config,botId:'',targetId:''}})).error.code,'UNAVAILABLE')
  assert.equal((await rpc({action:'pushSave',config:{...config,targetId:'missing'}})).error.code,'INVALID')
  assert.equal((await rpc({action:'pushSave',config:{...config,botId:'bot_other'}})).error.code,'INVALID')
  assert.equal((await rpc({action:'pushTest'})).error.code,'UNAVAILABLE')
  const stamp=new Date().toISOString()
  const notes=['A #工作 #待办','B #工作日','C #工作','D #工作'].map((content,i)=>({id:String(i),date:i===3?'2026-12-28':'2026-12-29',content,createdAt:stamp,updatedAt:stamp,isFavorite:false,deletedAt:i===2?stamp:null}))
  assert.equal((await rpc({action:'save',notes,revision:0})).ok,true)
  assert.equal((await rpc({action:'pushSave',config})).ok,true)
  assert.equal((await rpc({action:'pushTest'})).value,'测试消息已提交 DSH-IM。')
  assert.deepEqual(sent.pop(),['bot_weixin','me','拾光 · 微信推送测试（不含笔记）'])
  await tick(29);await tick(29)
  assert.deepEqual(sent,[['bot_weixin','me','拾光 · 2026-12-29（1条）\n\n1. A #工作 #待办']])
  assert.match((await rpc({action:'pushGet'})).value.last,/已提交 DSH-IM/)
  await tick(30)
  assert.equal(sent.length,1);assert.match((await rpc({action:'pushGet'})).value.last,/无匹配记录，已跳过/)
  assert.equal((await call('notes',{action:'pushGet'},signal,{})).error.code,'FORBIDDEN')
  assert.equal((await call('notes',{action:'pushTest'},signal,{})).error.code,'FORBIDDEN')
})

test('未安装 DSH-IM：不可用、不能启用、不发送',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'sg-push-'));t.after(()=>dir.remove());process.env.DSH_PROFILE_DIR=dir.path
  let call
  const scope={get:k=>k==='profileContext'?{dir:dir.path}:{},connection:{rpc:{handle:(_,fn)=>{call=fn}}}}
  apply({inject:(_,fn)=>fn(scope)})
  const rpc=input=>call('notes',input,signal,peer)
  const info=await rpc({action:'pushGet'})
  assert.equal(info.value.available,false);assert.deepEqual(info.value.bots,[])
  assert.equal((await rpc({action:'pushTest'})).error.code,'UNAVAILABLE')
  assert.equal((await rpc({action:'pushSave',config})).error.code,'UNAVAILABLE')
  assert.equal((await rpc({action:'pushSave',config:{enabled:false,time:'08:30',tags:[],botId:'',targetId:''}})).ok,true)
})
