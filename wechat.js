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
export function wechat(api=request,pause=delay){
  let active
  const stop=()=>{active?.controller.abort();active=undefined}
  const status=()=>({...active?.view,phase:active?.view.phase||'idle'})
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
  function fail(s,error){if(active===s){stop();active={view:{phase:'error',error},controller:new AbortController()}}}
  async function run({action,code}){
    if(action==='wxDisconnect')stop()
    if(action==='wxStart'){
      stop();const s=active={base:root,controller:new AbortController(),view:{phase:'starting'}}
      listen(s).catch(()=>fail(s,'微信连接失败或授权失效，请检查网络后重新扫码。'))
    }
    const s=active
    if(action==='wxVerify'&&s?.view.phase==='verify'){
      if(!/^\d{4,10}$/.test(code))return {...status(),error:'请输入微信显示的数字验证码。'}
      s.verify=code;s.view={phase:'scanned'}
    }
    if(action==='wxSend'){
      if(s?.view.phase!=='bound'||s.sending)throw Error()
      s.sending=true;delete s.view.error;delete s.view.sent
      try{
        await api(s,'sendmessage',{msg:{from_user_id:'',to_user_id:s.user,client_id:randomUUID(),message_type:2,message_state:2,context_token:s.context,item_list:[{type:1,text_item:{text:'拾光 · 微信连接测试（不含笔记）'}}]}})
        s.view.sent=new Date().toLocaleString('zh-CN')
      }catch{s.view.error='发送未确认，请先在微信发送「拾光测试」再试。'}finally{s.sending=false}
    }
    return status()
  }
  return {run,stop}
}
