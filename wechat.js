import {randomBytes,randomInt,randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import QRCode from 'qrcode'

const root='https://ilinkai.weixin.qq.com'
function origin(raw){
  const u=new URL(raw)
  if(u.protocol!=='https:'||u.port||!u.hostname.endsWith('.weixin.qq.com'))throw Error()
  return u.origin
}
async function request(s,path,body){
  const headers={'iLink-App-Id':'bot','iLink-App-ClientVersion':String(0x010400)}
  const options={headers,redirect:'error',signal:AbortSignal.any([s.controller.signal,AbortSignal.timeout(body?45000:35000)])}
  if(body){
    Object.assign(headers,{'Content-Type':'application/json',AuthorizationType:'ilink_bot_token',Authorization:`Bearer ${s.token}`,'X-WECHAT-UIN':Buffer.from(String(randomBytes(4).readUInt32BE())).toString('base64')})
    options.method='POST';options.body=JSON.stringify({...body,base_info:{channel_version:'1.4.0'}})
  }
  const response=await fetch(`${s.base}/ilink/bot/${path}`,options)
  if(!response.ok)throw Error()
  const data=await response.json()
  if(data.ret||data.errcode)throw Error()
  return data
}
export function wechat(api=request,pause=delay,{now=()=>new Date(),store,loadNotes}={}){
  let active
  const stop=()=>{active?.controller.abort();active=undefined}
  const status=()=>({...active?.view,phase:active?.view.phase||'idle'})
  // Daily push config/history persist on disk; the WeChat session stays in memory.
  const empty={config:{enabled:false,time:'21:00',tags:[]},history:[]}
  // store 是可选的 {read(), write(data)}; 没有时推送配置只存内存。
  let mem
  const readStore=()=>{try{return store?.read?.()||mem||empty}catch{return empty}}
  const writeStore=data=>{mem=data;try{store?.write?.(data)}catch{}}
  const pad=n=>String(n).padStart(2,'0')
  const stamp=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  const dayOf=d=>stamp(d).slice(0,10)
  const tagsOf=s=>[...new Set(s.match(/#[\p{L}\p{N}_-]+/gu)||[])]
  async function listen(s){
    const signal=s.controller.signal
    const wait=()=>pause(800,undefined,{signal})
    const qr=await api(s,'get_bot_qrcode?bot_type=3')
    if(!qr.qrcode||!qr.qrcode_img_content)throw Error()
    s.view={phase:'qr',qr:await QRCode.toDataURL(qr.qrcode_img_content,{width:240})}
    const deadline=Date.now()+300000
    while(!signal.aborted&&Date.now()<deadline){
      if(s.view.phase==='verify'&&!s.verify){await wait();continue}
      let path='get_qrcode_status?qrcode='+encodeURIComponent(qr.qrcode)
      if(s.verify){path+='&verify_code='+s.verify;s.verify=''}
      let data
      try{data=await api(s,path)}catch(e){if(e.name==='TimeoutError')continue;throw e}
      if(signal.aborted)return
      if(data.status==='confirmed'){
        if(!data.bot_token||!data.ilink_bot_id||!data.ilink_user_id)return fail(s,'微信未返回完整身份，无法安全绑定。')
        s.base=origin(data.baseurl||s.base);s.token=data.bot_token;s.user=data.ilink_user_id
        break
      }
      if(data.status==='scaned_but_redirect')s.base=origin('https://'+data.redirect_host)
      if(data.status==='need_verifycode')s.view={phase:'verify'}
      else if(data.status.startsWith('scaned'))s.view={phase:'scanned'}
      else if(data.status!=='wait')return fail(s,data.status==='binded_redirect'?'此机器人已绑定，请使用独立机器人。':'二维码已失效或验证受限，请重新扫码。')
      await wait()
    }
    if(!s.token)return fail(s,'二维码已过期，请重新扫码。')
    s.view={phase:'binding',code:String(randomInt(100000,1000000))}
    const expiry=Date.now()+300000
    let cursor=''
    while(!signal.aborted){
      if(s.view.phase==='binding'&&Date.now()>expiry)return fail(s,'绑定码已过期，请重新扫码。')
      let data
      try{data=await api(s,'getupdates',{get_updates_buf:cursor})}catch(e){if(e.name==='TimeoutError')continue;throw e}
      if(signal.aborted)return
      if(s.view.phase==='binding'&&Date.now()>expiry)return fail(s,'绑定码已过期，请重新扫码。')
      cursor=data.get_updates_buf??cursor
      for(const m of data.msgs||[]){
        if(m.from_user_id!==s.user||m.message_type!==1||m.group_id||!m.context_token)continue
        const text=m.item_list?.find(i=>i.type===1)?.text_item?.text?.trim()
        if(s.view.phase==='binding'&&text===s.view.code){
          s.context=m.context_token;s.view={phase:'bound',user:'••••'+s.user.split('@')[0].slice(-4)}
        }else if(s.view.phase==='bound'&&text==='拾光测试'){
          s.context=m.context_token;s.view.received=new Date().toLocaleString('zh-CN')
        }
      }
      await wait()
    }
  }
  const bound=()=>active?.view.phase==='bound'
  async function build(config,date){
    const res=await loadNotes()
    if(!res?.ok||res.value.mode==='pending')throw Error('storage')
    const picked=res.value.notes.filter(n=>!n.deletedAt&&n.date===date&&(!config.tags.length||tagsOf(n.content).some(k=>config.tags.includes(k))))
      .sort((a,b)=>a.createdAt.localeCompare(b.createdAt))
    if(!picked.length)return ''
    return `拾光 · ${date}（${picked.length}条）\n\n`+picked.map((n,i)=>`${i+1}. ${n.content}`).join('\n\n')
  }
  async function pushText(text,kind){
    if(!bound()||active.sending)return {error:'发送未完成，请稍后再试。'}
    active.sending=true
    try{
      await api(active,'sendmessage',{msg:{from_user_id:'',to_user_id:active.user,client_id:randomUUID(),message_type:2,message_state:2,context_token:active.context,item_list:[{type:1,text_item:{text}}]}})
      return {sent:new Date().toLocaleString('zh-CN'),count:String((text.match(/（(\d+)条）/)||[])[1]||'1')}
    }catch{return {error:'发送未确认，请先在微信发送「拾光测试」刷新会话，再重试。'}}finally{active.sending=false}
  }
  function fail(s,error){if(active===s){stop();active={view:{phase:'error',error},controller:new AbortController()}}}
  async function run(input){
    const {action,code}=input
    if(action==='wxDisconnect'){stop();const data=readStore();data.config.enabled=false;writeStore(data)}
    if(action==='wxStart'){
      stop();active={base:root,controller:new AbortController(),view:{phase:'starting'}}
      listen(active).catch(()=>fail(active,'微信连接失败或授权失效，请检查网络后重试。'))
    }
    if(action==='wxDailyGet')return {...status(),daily:readStore()}
    if(action==='wxDailySave'){
      const data=readStore(), c=input.config
      if(!c||typeof c.enabled!=='boolean'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.time)||!Array.isArray(c.tags)||
        !c.tags.every(k=>typeof k==='string'&&/^#[\p{L}\p{N}_-]+$/u.test(k)))return {...status(),error:'请检查推送时间和标签。'}
      if(c.enabled&&!bound())return {...status(),error:'请先完成微信绑定，再开启每日推送。'}
      data.config={enabled:c.enabled,time:c.time,tags:[...new Set(c.tags)]};writeStore(data)
      return {...status(),daily:data}
    }
    if(action==='wxDailyPreview')return {...status(),preview:await build(readStore().config,dayOf(now()))||'今日没有匹配标签的记录。'}
    if(action==='wxDailySend'){
      if(!bound())return {...status(),error:'请先完成微信绑定。'}
      let text
      try{text=await build(readStore().config,dayOf(now()))}catch{return {...status(),error:'读取记录失败，请稍后再试。'}}
      if(!text)return {...status(),error:'今日没有匹配标签的记录。'}
      const result=await pushText(text,'manual')
      if(result.sent){
        const data=readStore()
        writeStore({...data,history:[{at:stamp(now()),kind:'manual',status:'sent',count:result.count},...data.history].slice(0,30)})
      }
      return {...status(),...result}
    }
    if(action==='wxVerify'&&active?.view.phase==='verify'){
      if(!/^\d{4,10}$/.test(code))return {...status(),error:'请输入微信显示的数字验证码。'}
      active.verify=code;active.view={phase:'scanned'}
    }
    if(action==='wxSend'){
      const cur=active
      if(cur?.view.phase!=='bound'||cur.sending)throw Error()
      cur.sending=true;delete cur.view.error;delete cur.view.sent
      try{
        await api(cur,'sendmessage',{msg:{from_user_id:'',to_user_id:cur.user,client_id:randomUUID(),message_type:2,message_state:2,context_token:cur.context,item_list:[{type:1,text_item:{text:'拾光 · 微信连接测试（不含笔记）'}}]}})
        cur.view.sent=new Date().toLocaleString('zh-CN')
      }catch{cur.view.error='发送未确认，请先在微信发送「拾光测试」再试。'}finally{cur.sending=false}
    }
    return status()
  }
  async function tick(){
    const data=readStore(), today=dayOf(now()), time=stamp(now()).slice(11)
    if(!data.config.enabled||data.config.time!==time||data.day===today||active?.view.phase!=='bound')return
    // Claim the slot before dispatch so a timeout never causes a duplicate send.
    const record=(status,extra={})=>{
      const cur=readStore()
      writeStore({...cur,day:today,history:[{at:stamp(now()),kind:'daily',status,...extra},...cur.history].slice(0,30)})
    }
    let outcome
    try{
      const text=await build(data.config,today)
      if(!text)record('skipped',{detail:'无匹配记录'})
      else outcome=await pushText(text,'daily')
    }catch{record('failed',{detail:'读取记录失败'})}
    if(outcome?.error)record('failed',{detail:outcome.error})
    else if(outcome?.sent)record('sent',{count:outcome.count})
    if(!outcome)writeStore({...readStore(),day:today})
  }
  const timer=setInterval(()=>{if(readStore().config.enabled)tick().catch(()=>{})},30000)
  timer.unref?.()
  return {run,tick,stop(){stop();clearInterval(timer)}}
}
