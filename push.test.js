import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {apply,dailyPush} from './index.js'

const signal=new AbortController().signal, peer={principal:{kind:'owner'}}
const bots=[{botId:'bot_weixin',channel:'weixin'}]
const targets=[{targetId:'me',name:'我',kind:'user'}]
const chat={kind:'user',route:{toUserId:'o9cq80w-oa-oZdtSWZfytQq6qEuY@im.wechat'},name:'苏晓兵',lastSpokeAt:'2026-12-29T07:58:00.000Z'}
const config={enabled:true,time:'18:00',tags:['#工作','#待办'],botId:'bot_weixin',targetId:'me'}

test('DSH-IM 推送：仅 owner、读取已聊会话、一键建目标、校验目标、精确标签、跨重载去重',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'sg-push-'));t.after(()=>dir.remove());process.env.DSH_PROFILE_DIR=dir.path
  const sent=[], created=[], live=[targets[0]], deliveryCalls=[]
  const dshIm={
    listBots:async()=>bots,
    listTargets:async id=>id==='bot_weixin'?live:[],
    createTarget:async(b,target)=>{created.push([b,target]);live.push(target);return target},
    send:async(b,targetId,text)=>{sent.push([b,targetId,text]);return {sent:true}},
  }
  let call
  const delivery=async(channel,endpoint,payload)=>{
    deliveryCalls.push([channel,endpoint])
    if(endpoint==='target.suggestion.list')return {ok:true,value:{botId:payload.botId,channel:'weixin',suggestions:[{...chat,context:{speakerName:chat.name,lastSpokeAt:chat.lastSpokeAt}}]}}
    if(endpoint==='target.create'){live.push(payload.target);return {ok:true,value:payload.target}}
    return {ok:false,error:{code:'bad-request',message:'Invalid delivery request.'}}
  }
  const scope={get:k=>k==='profileContext'?{dir:dir.path}:{},dshIm,connection:{rpc:{call:delivery,handle:(_,fn)=>{call=fn}}}}
  apply({inject:(_,fn)=>fn(scope)})
  const rpc=input=>call('notes',input,signal,peer), tick=d=>dailyPush(scope,()=>dshIm,()=>delivery).tick(new Date(2026,11,d,18,0),signal)
  const first=await rpc({action:'pushGet'})
  assert.equal(first.value.config.enabled,false);assert.equal(first.value.available,true)
  assert.deepEqual(first.value.bots,bots);assert.deepEqual(first.value.targetsByBot,{bot_weixin:targets})
  assert.deepEqual(first.value.suggestionsByBot,{bot_weixin:[{kind:'user',route:chat.route,name:'苏晓兵',lastSpokeAt:chat.lastSpokeAt}]})
  assert.equal((await rpc({action:'pushTarget',config:{botId:'bot_weixin'}})).error.code,'INVALID')
  assert.equal((await rpc({action:'pushTest'})).error.code,'UNAVAILABLE')
  const made=await rpc({action:'pushTarget',config:{botId:'bot_weixin'},suggestion:chat})
  assert.equal(made.ok,true);assert.equal(made.value.targetId,'sg-o9cq80w-oa-ozdtswzfytqq6qeuy-im-wechat')
  assert.equal(made.value.config.targetId,made.value.targetId)
  assert.deepEqual(created,[],'suggestion.create 应走 DSH-IM 投递通道，不重复调用 createTarget')
  assert.equal((await rpc({action:'pushTest',config:{botId:'bot_weixin',targetId:made.value.targetId}})).value,'测试消息已提交 DSH-IM。')
  assert.deepEqual(sent.pop(),['bot_weixin',made.value.targetId,'拾光 · 微信推送测试（不含笔记）'])
  assert.deepEqual(deliveryCalls,[['/dsh-im-delivery','target.suggestion.list'],['/dsh-im-delivery','target.create']])
  assert.equal((await rpc({action:'pushSave',config:{...config,botId:'',targetId:''}})).error.code,'UNAVAILABLE')
  assert.equal((await rpc({action:'pushSave',config:{...config,targetId:'missing'}})).error.code,'INVALID')
  assert.equal((await rpc({action:'pushSave',config:{...config,botId:'bot_other'}})).error.code,'INVALID')
  assert.equal((await rpc({action:'pushTest'})).value,'测试消息已提交 DSH-IM。')
  const stamp=new Date().toISOString()
  const notes=['A #工作 #待办','B #工作日','C #工作','D #工作'].map((content,i)=>({id:String(i),date:i===3?'2026-12-28':'2026-12-29',content,createdAt:stamp,updatedAt:stamp,isFavorite:false,deletedAt:i===2?stamp:null}))
  assert.equal((await rpc({action:'save',notes,revision:0})).ok,true)
  assert.equal((await rpc({action:'pushSave',config})).ok,true)
  assert.equal((await rpc({action:'pushTest'})).value,'测试消息已提交 DSH-IM。')
  assert.deepEqual(sent.pop(),['bot_weixin','me','拾光 · 微信推送测试（不含笔记）'])
  sent.length=0
  await tick(29);await tick(29)
  assert.deepEqual(sent,[['bot_weixin','me','拾光 · 2026-12-29（1条）\n\n1. A #工作 #待办']])
  sent.length=0
  assert.match((await rpc({action:'pushGet'})).value.last,/已提交 DSH-IM/)
  await tick(30)
  assert.equal(sent.length,0);assert.match((await rpc({action:'pushGet'})).value.last,/无匹配记录，已跳过/)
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

test('已聊会话走 DSH-IM 投递通道：通道缺失时不建目标，候选为空属正常',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'sg-push-'));t.after(()=>dir.remove());process.env.DSH_PROFILE_DIR=dir.path
  let call, created=0
  const dshIm={listBots:async()=>bots,listTargets:async()=>[],createTarget:async()=>{created++},send:async()=>({sent:true})}
  const scope={get:k=>k==='profileContext'?{dir:dir.path}:{},dshIm,connection:{rpc:{handle:(_,fn)=>{call=fn}}}}
  apply({inject:(_,fn)=>fn(scope)})
  const rpc=input=>call('notes',input,signal,peer)
  const info=await rpc({action:'pushGet'})
  assert.equal(info.value.available,true);assert.deepEqual(info.value.suggestionsByBot,{})
  const res=await rpc({action:'pushTarget',config:{botId:'bot_weixin'},suggestion:chat})
  assert.equal(res.error.code,'TARGET_CREATE');assert.equal(created,0)
})
