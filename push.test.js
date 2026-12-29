import test from 'node:test'
import assert from 'node:assert/strict'
import {wechat} from './wechat.js'
import {apply} from './index.js'
import {setTimeout as pause} from 'node:timers/promises'

test('非本人不能操作微信',async()=>{
  let rpc
  apply({inject:(_,fn)=>fn({get:()=>null,connection:{rpc:{handle:(_,f)=>rpc=f}}})})
  const signal=new AbortController().signal
  assert.equal((await rpc('notes',{action:'wxStart'},signal,{})).error.code,'FORBIDDEN')
  assert.equal((await rpc('notes',{action:'wxStatus'},signal,{principal:{kind:'owner'}})).value.phase,'idle')
})

test('扫码、验证、拒绝其他发送者、双向测试和断开',async t=>{
  const sent=[],messages=[]
  const wx=wechat(async(s,path,body)=>{
    if(path.startsWith('get_bot_qrcode'))return {qrcode:'ticket',qrcode_img_content:'https://example.org'}
    if(path.startsWith('get_qrcode_status'))return path.includes('verify_code=123456')?{status:'confirmed',bot_token:'secret',ilink_bot_id:'bot',ilink_user_id:'owner1234'}:{status:'need_verifycode'}
    if(path==='getupdates')return {msgs:messages.splice(0)}
    sent.push(body.msg);return {}
  },(_,v,o)=>pause(2,v,o))
  t.after(wx.stop)
  const run=(action='wxStatus',code)=>wx.run({action,code})
  async function until(check){for(let i=0;i<200;i++){const v=await run();if(check(v))return v;await pause(5)}assert.fail('timeout')}
  await run('wxStart');await until(v=>v.phase==='verify');await run('wxVerify','123456')
  const {code}=await until(v=>v.phase==='binding')
  const msg=(id,text)=>({from_user_id:id,message_type:1,context_token:'context',item_list:[{type:1,text_item:{text}}]})
  messages.push(msg('other',code),msg('owner1234','wrong'));await until(()=>!messages.length)
  assert.equal((await run()).phase,'binding');await assert.rejects(run('wxSend'))
  messages.push(msg('owner1234',code),msg('owner1234','拾光测试'))
  await until(v=>v.received);const result=await run('wxSend')
  assert.ok(result.sent);assert.doesNotMatch(JSON.stringify(result),/secret|context|owner1234/)
  assert.equal(sent.length,1);assert.equal(sent[0].to_user_id,'owner1234');assert.equal(sent[0].context_token,'context')
  assert.equal((await run('wxDisconnect')).phase,'idle');await assert.rejects(run('wxSend'))
})

test('扫码拒绝非微信域名，不向其他主机交付凭证',async t=>{
  const urls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    urls.push(url)
    assert.equal(options.redirect,'error')
    return Response.json(urls.length===1?{qrcode:'ticket',qrcode_img_content:'example'}:
      {status:'confirmed',bot_token:'secret',ilink_bot_id:'bot',ilink_user_id:'user',baseurl:'https://weixin.qq.com.example.org'})
  })
  const wx=wechat();t.after(wx.stop)
  await wx.run({action:'wxStart'})
  for(let i=0;i<100;i++){
    if((await wx.run({action:'wxStatus'})).phase==='error')break
    await pause(5)
  }
  assert.equal((await wx.run({action:'wxStatus'})).phase,'error')
  assert.equal(urls.length,2);assert.ok(urls.every(u=>new URL(u).hostname==='ilinkai.weixin.qq.com'))
})
