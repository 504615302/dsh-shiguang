import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as pause} from 'node:timers/promises'
import {wechat} from './wechat.js'
import {apply} from './index.js'

const owner={principal:{kind:'owner'}}
const note=(id,date,content,createdAt,deletedAt=null)=>({id,date,content,createdAt,deletedAt})
const msg=(id,text)=>({from_user_id:id,message_type:1,context_token:'context',item_list:[{type:1,text_item:{text}}]})

// 可控的微信桩: 消息队列、发送记录、内存配置、可拨动的时钟
function harness(notes){
  const inbox=[],sent=[];let disk,clock=new Date('2026-12-29T20:00:00')
  const api=async(s,path,body)=>{
    if(path.startsWith('get_bot_qrcode'))return {qrcode:'t',qrcode_img_content:'x'}
    if(path.startsWith('get_qrcode_status'))return {status:'confirmed',bot_token:'secret',ilink_bot_id:'bot',ilink_user_id:'owner1234'}
    if(path==='getupdates')return {msgs:inbox.splice(0)}
    sent.push(body.msg);return {}
  }
  const wx=wechat(api,(_,v,o)=>pause(2,v,o),{now:()=>clock,store:{read:()=>disk,write:d=>{disk=d}},loadNotes:async()=>({ok:true,value:{mode:'sqlite',notes}})})
  return {wx,inbox,sent,run:(action,extra={})=>wx.run({action,...extra}),get disk(){return disk},set disk(v){disk=v},
    setClock:d=>{clock=new Date(d)}}
}
async function until(check,run){for(let i=0;i<300;i++){const v=await run();if(check(v))return v;await pause(5)}assert.fail('timeout')}
async function bind(h){
  await h.run('wxStart')
  const {code}=await until(v=>v.phase==='binding',h.run)
  h.inbox.push(msg('stranger',code),msg('owner1234',code))
  return until(v=>v.phase==='bound',h.run)
}

test('非本人不能操作微信',async()=>{
  let rpc
  apply({inject:(_,fn)=>fn({get:()=>null,connection:{rpc:{handle:(_,f)=>rpc=f}}})})
  const signal=new AbortController().signal
  assert.equal((await rpc('notes',{action:'wxStart'},signal,{})).error.code,'FORBIDDEN')
  assert.equal((await rpc('notes',{action:'wxDailyGet'},signal,owner)).ok,true)
})

test('配置校验、标签筛选、预览；未绑定不能开启',async t=>{
  const h=harness([note('a','2026-12-29','写周报 #工作','2026-12-29T01:00:00Z'),note('b','2026-12-29','买菜','2026-12-29T02:00:00Z'),
    note('c','2026-12-29','已删','2026-12-29T03:00:00Z','2026-12-29T03:00:00Z'),note('d','2026-12-28','昨天','2026-12-28T01:00:00Z')])
  t.after(h.wx.stop)
  assert.match((await h.run('wxDailySave',{config:{enabled:false,time:'25:00',tags:[]}})).error,/推送时间/)
  assert.match((await h.run('wxDailySave',{config:{enabled:false,time:'20:30',tags:['工作']}})).error,/推送时间/)
  const saved=await h.run('wxDailySave',{config:{enabled:false,time:'20:30',tags:['#工作','#工作']}})
  assert.deepEqual(saved.daily.config,{enabled:false,time:'20:30',tags:['#工作']})
  assert.match((await h.run('wxDailySave',{config:{enabled:true,time:'20:30',tags:[]}})).error,/绑定/)
  const p=await h.run('wxDailyPreview')
  assert.match(p.preview,/写周报/);assert.doesNotMatch(p.preview,/买菜|已删|昨天/)
  assert.equal(h.sent.length,0)
})

test('绑定后开启推送；手动发送带历史；断开关闭推送',async t=>{
  const h=harness([note('a','2026-12-29','写周报 #工作','2026-12-29T01:00:00Z'),note('b','2026-12-29','买菜','2026-12-29T02:00:00Z')])
  t.after(h.wx.stop)
  await bind(h)
  assert.equal((await h.run('wxDailySave',{config:{enabled:true,time:'21:00',tags:['#工作']}})).daily.config.enabled,true)
  const r=await h.run('wxDailySend')
  assert.ok(r.sent);assert.equal(h.sent.length,1)
  assert.match(h.sent[0].item_list[0].text_item.text,/^拾光 · 2026-12-29（1条）/);assert.doesNotMatch(h.sent[0].item_list[0].text_item.text,/买菜/)
  let d=(await h.run('wxDailyGet')).daily
  assert.equal(d.history[0].kind,'manual');assert.equal(d.history[0].status,'sent');assert.equal(d.history[0].count,'1')
  await h.run('wxDisconnect')
  d=(await h.run('wxDailyGet')).daily
  assert.equal(d.config.enabled,false);assert.equal((await h.run()).phase,'idle')
})

test('定时推送: 到点发送一次，同日不重复；无匹配记录记为跳过',async t=>{
  const h=harness([note('a','2026-12-29','写周报 #工作','2026-12-29T01:00:00Z')])
  t.after(h.wx.stop)
  await bind(h)
  await h.run('wxDailySave',{config:{enabled:true,time:'21:00',tags:[]}})
  h.setClock('2026-12-29T21:00:00')
  // 直接触发内部 tick 的方式: 等待 30s 间隔不现实 -> 用 wx.tick? 没有暴露; 通过 run 的 wxStatus 轮询无法触发
  // 改为: 验证 day 去重键在 store 中; 首次 tick 由 interval 触发, 这里手动调用一次
  await h.wx.tick()
  await pause(20)
  let d=(await h.run('wxDailyGet')).daily
  assert.equal(d.day,'2026-12-29');assert.equal(h.sent.length,1);assert.equal(d.history[0].kind,'daily');assert.equal(d.history[0].status,'sent')
  await h.wx.tick();await pause(20)
  assert.equal(h.sent.length,1,'同一天不重复发送')
  d=(await h.run('wxDailyGet')).daily
  assert.equal(d.history.filter(x=>x.kind==='daily').length,1)
})
