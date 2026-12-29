const React = require('react')
const {useState: state, useRef, useEffect, useMemo} = React
const id = 'dsh-shiguang'
const pad = n => String(n).padStart(2,'0')
const local = (d=new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
const tags = s => [...new Set(s.match(/#[\p{L}\p{N}_-]+/gu)||[])]
const time = n => new Date(n.createdAt).toLocaleTimeString('zh-CN',{hour12:false})
const words = {
  title:'拾光', backup:'备份', restore:'导入备份', export:'导出当前列表', reload:'重新加载',
  prompt:'此刻，想记下什么？用 #标签 整理想法', hint:'Shift + Enter 换行', save:'记录 ↵',
  today:'今天', back:'回到今天', date:'记录日期', search:'搜索全部记录', empty:'还没有记录',
  day:'按日', all:'全部', star:'收藏', trash:'回收站', copy:'复制', edit:'编辑', remove:'删除',
  undo:'恢复', cancel:'取消', update:'保存修改', merge:'仅导入本地不存在的记录，继续吗？', invalid:'无法识别此备份',
  month:'本月', days:'天', count:'条', next:'下个月', prev:'上个月', clear:'清除', copied:'已复制', more:'显示更多'
}
function download(ext, content){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}))
  a.download=`shiguang-${local()}.${ext}`
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function Icon({size=18}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7 3v4m10-4v4M3 10h18"/><circle cx="15.5" cy="15.5" r="1.6" fill="currentColor"/></svg>
}
function Assistant({job,t,rpc,close,apply,busy}){
  const modal=useRef(), [result,setResult]=state(''), [working,setWorking]=state(false), [err,setErr]=state('')
  useEffect(()=>{const node=modal.current;node?.showModal();return ()=>node?.close()},[])
  async function run(){
    setWorking(true);setErr('')
    try{
      const res=await rpc({action:job.note?'polish':'weekly',entries:job.entries})
      if(!res.ok)throw Error(res.error.message)
      setResult(res.value)
    }catch(e){setErr(e.message)}finally{setWorking(false)}
  }
  return <dialog ref={modal} aria-label={t(job.note?'polish':'weekly')} onCancel={close} style={{width:'min(560px,90vw)',maxHeight:'85vh',border:'1px solid #8885',borderRadius:16,padding:22,background:'Canvas',color:'CanvasText'}}>
    <strong>✦ {t(job.note?'polish':'weekly')}</strong>
    <p>{job.range} · {job.entries.length} {t('count')}</p>
    <div style={{maxHeight:'23vh',overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{job.entries.map((n,i)=><p key={i}>{!job.note&&n.date+' · '}{n.content}</p>)}</div>
    {result?<textarea aria-label={t('preview')} style={{width:'100%',height:'30vh',marginBlock:12}} value={result} onChange={e=>setResult(e.target.value)}/>:<p>{t('privacy')}</p>}
    {err&&<p role="alert">{err}</p>}
    <div className="row" style={{flexWrap:'wrap'}}><button onClick={close}>{t('closeAI')}</button>
      {result?<><button onClick={async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText(result);b.textContent=t('copied')}catch{setErr(t('manual'))}}}>{t('copy')}</button>
      {job.note?<button className="primary" disabled={busy||!result.trim()} onClick={()=>apply(result)}>{t('adopt')}</button>:<button className="primary" onClick={()=>download('md',job.range+'\n\n'+result)}>Markdown ↓</button>}</>:<button className="primary" disabled={working} onClick={run}>{t(working?'working':'generate')}</button>}</div>
  </dialog>
}
function PushSettings({rpc,topics,close}){
  const modal=useRef(), [info,setInfo]=state(null), [working,setWorking]=state(false)
  const [raw,setRaw]=state(''), [err,setErr]=state(''), [message,setMessage]=state('')
  const selected=[...new Set(raw.split(/[\s,，]+/).filter(Boolean))]
  const config={...info?.config,tags:selected}
  const valid=!!config.time&&selected.length>0&&selected.every(k=>/^#[\p{L}\p{N}_-]+$/u.test(k))
  const bots=info?.bots||[], targets=info?.targetsByBot?.[config.botId]||[]
  const chats=info?.suggestionsByBot?.[config.botId]||[]
  const draft=config.targetId?.startsWith('NEW:')?JSON.parse(config.targetId.slice(4)):null
  const ready=!!info?.available&&bots.some(b=>b.botId===config.botId)&&(!!draft||targets.some(t=>t.targetId===config.targetId))
  function reset(){setErr('');setMessage('')}
  function change(patch){reset();setInfo({...info,config:{...config,...patch}})}
  function editTags(value){reset();setRaw(value)}
  function targetName(){return draft?.name||(targets.find(t=>t.targetId===config.targetId)?.name)||config.targetId}
  async function run(action){
    if(action==='pushTest'&&!window.confirm(`立即向「${targetName()}」发送一条固定测试消息？不含笔记。`))return
    if(action==='pushSave'&&config.enabled&&!window.confirm(`已确认接收人「${targetName()}」？每天 ${config.time} 将发送匹配 ${selected.join('、')} 的当日笔记全文。`))return
    setWorking(true);reset()
    try{
      // A picked chat is created as a real DSH-IM target on first use, then used like a saved one.
      const create=async()=>{
        const r=await rpc({action:'pushTarget',config:{botId:config.botId},suggestion:draft})
        if(!r.ok)throw Error(r.error.message)
        setInfo({...info,...r.value,config:{...config,...r.value.config}})
        return r.value.targetId
      }
      let targetId=config.targetId
      if(draft&&(action==='pushTest'||action==='pushSave'))targetId=await create()
      const res=await rpc(action==='pushSave'||action==='pushPreview'?{action,config:{...config,targetId}}
        :action==='pushTest'?{action,config:{botId:config.botId,targetId}}:{action})
      if(!res.ok)throw Error(res.error.message)
      if(action==='pushGet'||action==='pushSave'){
        setInfo(res.value);setRaw(res.value.config.tags.join(' '))
        if(action==='pushSave')setMessage(res.value.config.enabled?'已保存并开启每日推送。':'已保存，推送已关闭。')
        if(action==='pushSave'&&draft)setMessage('已新建投递目标并保存。请点「测试推送」确认微信能收到。')
      }else setMessage(res.value||'今日暂无匹配记录。')
    }catch(e){setErr(e.message)}finally{setWorking(false)}
  }
  useEffect(()=>{const node=modal.current;node.showModal();run('pushGet');return ()=>node.close()},[])
  return <dialog ref={modal} className="push" aria-label="微信每日推送" onCancel={close}>
    <div className="row"><h2>微信每日推送</h2><button onClick={close}>关闭</button></div>
    {info&&<fieldset disabled={working}>
      <p>通过 DSH-IM 的微信机器人主动发送。{!info.available&&'未检测到 DSH-IM 服务，请先在「设置 → IM机器人」接入微信机器人。'}</p>
      <div className="row"><label><input type="checkbox" checked={config.enabled} disabled={!ready&&!config.enabled} onChange={e=>change({enabled:e.target.checked})}/> 启用</label>
        <label>每天（本机时间）<input type="time" value={config.time} onChange={e=>change({time:e.target.value})}/></label></div>
      <label>微信机器人
        <select value={config.botId||''} onChange={e=>change({botId:e.target.value,targetId:''})}>
          <option value="">请选择机器人</option>
          {bots.map(b=><option key={b.botId} value={b.botId}>{b.channel} · {b.botId}</option>)}
        </select></label>
      {info.available&&!bots.length&&<p>未发现已接入的机器人：请先在「设置 → IM机器人」完成微信扫码登录。</p>}
      {config.botId&&!targets.length&&!chats.length&&<p>暂无投递目标，也没有已聊会话：请先在微信里给机器人发一条消息，再点下方「刷新机器人和会话」。</p>}
      <label>投递目标
        <select value={config.targetId||''} disabled={!config.botId} onChange={e=>change({targetId:e.target.value})}>
          <option value="">请选择目标</option>
          {chats.map((s,i)=><option key={'NEW:'+JSON.stringify(s)} value={'NEW:'+JSON.stringify(s)}>{s.kind==='user'&&chats.filter(c=>c.kind==='user').length===1?'发送给自己 · ':''}{s.name||'未命名微信用户'}{s.lastSpokeAt?' · '+new Date(s.lastSpokeAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):''}</option>)}
          {targets.map(t=><option key={t.targetId} value={t.targetId}>{t.name||t.targetId}（{t.kind}）</option>)}
        </select></label>
      <label>匹配任一完整标签<input type="text" placeholder="#工作 #待办（用空格分隔）" value={raw} onChange={e=>editTags(e.target.value)}/></label>
      <div className="choices">{[...topics.keys()].map(k=><button key={k} aria-pressed={selected.includes(k)} onClick={()=>editTags((selected.includes(k)?selected.filter(s=>s!==k):[...selected,k]).join(' '))}>{k}</button>)}</div>
      <p>仅发送截至推送时间的当日原文，排除回收站，无匹配则跳过。请保持 Harness 运行，错过不补发。</p>
      <p>最近状态：{info.last||'暂无推送记录'}</p>
      <div className="row"><button disabled={!valid} onClick={()=>run('pushPreview')}>预览今日内容</button>
        <button disabled={!ready} onClick={()=>run('pushTest')}>测试推送</button>
        <button className="primary" disabled={config.enabled&&(!valid||!ready)} onClick={()=>run('pushSave')}>保存</button></div>
      <div className="row"><button onClick={()=>run('pushGet')}>刷新机器人和会话</button></div>
    </fieldset>}
    {working&&<progress/>}{err&&<p className="error" role="alert">{err}</p>}
    {message&&<div className="pushResult" aria-live="polite">{message}</div>}
  </dialog>
}
function Page({rpc,t}){
  const [db,setDB]=state(null), [busy,lock]=state(false), [error,fail]=state(''), [notice,tell]=state('')
  const [date,select]=state(()=>local()), [month,turn]=state(date.slice(0,7)), [target,setTarget]=state('')
  const [mode,view]=state('day'), [query,search]=state(''), [tag,filter]=state(''), [limit,show]=state(60)
  const [edit,change]=state(null), input=useRef(), file=useRef(), pending=useRef(false)
  const [draft,write]=state(()=>{try{return sessionStorage.getItem(id)||''}catch{return ''}})
  function type(s){write(s);try{sessionStorage.setItem(id,s)}catch{}}
  async function transact(notes,done){
    if(pending.current)return
    pending.current=true; lock(true); fail(''); tell('')
    try{
      const res=await rpc(notes ? {action:'save',revision:db.revision,mode:db.mode,notes} : {action:'load'})
      if(!res.ok)throw Error(res.error.message)
      setDB(res.value); done?.()
    }catch(e){fail(String(e.message))}finally{pending.current=false;lock(false)}
  }
  useEffect(()=>{transact()},[])
  function open(m,d=date,q='',key=''){
    view(m);select(d);turn(d.slice(0,7));search(q);filter(key);show(60)
  }
  function add(){
    if(!draft.trim()||!db||busy)return
    const now=new Date(), stamp=now.toISOString(), d=target||local(now)
    const n={id:crypto.randomUUID(),content:draft,date:d,createdAt:stamp,updatedAt:stamp,isFavorite:false,deletedAt:null}
    transact([n,...db.notes],()=>{type('');setTarget('');open('day',d);input.current?.focus()})
  }
  function update(n,patch,done){
    transact(db.notes.map(x=>x.id===n.id?{...n,...patch,updatedAt:new Date().toISOString()}:x),done)
  }
  async function restore(f){
    if(!f)return
    try{
      const data=JSON.parse(await f.text())
      if(data.format!=='shiguang-1'||!Array.isArray(data.notes))throw Error(t('invalid'))
      const ids=new Set(db.notes.map(n=>n.id)), extra=data.notes.filter(n=>!ids.has(n.id))
      if(extra.length && window.confirm(`${extra.length} ${t('count')} · ${t('merge')}`))transact([...db.notes,...extra],()=>open('all'))
      else if(!extra.length)tell(`+0 ${t('count')}`)
    }catch(e){fail(e.message)}
  }
  const {counts,topics,sorted}=useMemo(()=>{
    const counts={},topics=new Map()
    for(const n of db?.notes||[])if(!n.deletedAt){
      counts[n.date]=(counts[n.date]||0)+1
      for(const k of tags(n.content))topics.set(k,(topics.get(k)||0)+1)
    }
    const sorted=[...(db?.notes||[])].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt))
    return {counts,topics,sorted}
  },[db])
  const list=useMemo(()=>sorted.filter(n=>Boolean(n.deletedAt)===(mode==='trash') && (mode!=='day'||date===n.date) && (mode!=='star'||n.isFavorite) && (!tag||tags(n.content).includes(tag)) && n.content.toLowerCase().includes(query.trim().toLowerCase())),[sorted,date,mode,tag,query])
  const [y,m]=month.split('-').map(Number), today=local()
  const shift=k=>turn(local(new Date(y,m-1+k,1)).slice(0,7))
  const days=Object.keys(counts).filter(d=>d.startsWith(month))
  const [job,setJob]=state(null), [push,setPush]=state(false)
  const week=()=>{
    const day=new Date(date+'T12:00:00');day.setDate(day.getDate()-(day.getDay()+6)%7)
    const start=local(day);day.setDate(day.getDate()+6);const end=local(day)
    const entries=sorted.filter(n=>!n.deletedAt&&n.date>=start&&n.date<=end).reverse().map(({date,content})=>({date,content}))
    if(!entries.length)return tell(t('emptyWeek'))
    setJob({range:start+' – '+end,entries})
  }
  const chip=k=><button className="tag" key={k} onClick={()=>open('all',date,'',k)}>{k}</button>
  return <div className="sg"><style>{css}</style><div className="wrap">
    <div className="row toolbar"><h2><Icon size={23}/>{t('title')}</h2><span role="status">{notice}</span>
      <label className="find"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="8" cy="8" r="6"/><path d="m13 13 5 5"/></svg><input type="search" aria-label={t('search')} placeholder={t('search')} value={query} onChange={e=>open(mode==='day'?'all':mode,date,e.target.value,tag)}/></label>
      <button disabled={!db||busy} onClick={week}>✦ {t('weekly')}</button>
      <details onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary').focus()}}}>
      <summary aria-label={'微信每日推送 / '+t('backup')+' / '+t('export')}>•••</summary><div className="menu" onClick={e=>{e.currentTarget.parentElement.open=false}}>
      <button disabled={!db||busy} onClick={()=>setPush(true)}>微信每日推送</button>
      <button disabled={!db||busy} onClick={()=>download('json',JSON.stringify({format:'shiguang-1',notes:db.notes}))}>{t('backup')}</button>
      <button disabled={!db||busy} onClick={()=>file.current.click()}>{t('restore')}</button>
      <input hidden type="file" accept=".json" ref={file} onChange={e=>{restore(e.target.files[0]);e.target.value=''}}/>
      <button disabled={!list.length} onClick={()=>download('md',list.map(n=>`## ${n.date} ${time(n)}\n\n${n.content}`).join('\n\n'))}>{t('export')}</button>
      </div></details></div>
    {error&&<p role="alert" className="error">{error} <button onClick={()=>transact(undefined,()=>change(null))}>{t('reload')}</button></p>}
    {db?.mode&&<p role="status">{t(db.mode==='pending'?'pendingMode':'jsonMode')}</p>}
    {job&&<Assistant job={job} t={t} rpc={rpc} busy={busy} close={()=>setJob(null)} apply={content=>{change({...job.note,content});setJob(null)}}/>}
    {push&&<PushSettings rpc={rpc} topics={topics} close={()=>setPush(false)}/>}
    {busy&&<progress/>}
    <div className="composer">
      <textarea rows={2} autoFocus ref={input} placeholder={t('prompt')} value={draft} readOnly={busy&&!!db} onChange={e=>type(e.target.value)} onKeyDown={e=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();if(!e.repeat)add()}
      }}/>
      <div className="row"><input type="date" aria-label={t('date')} value={target||today} onChange={e=>setTarget(e.target.value)}/>
        {target&&<button onClick={()=>setTarget('')}>{t('today')}</button>}<small>{t('hint')}</small>
        <button className="primary" disabled={!draft.trim()||busy||!db} onClick={add}>{t('save')}</button></div>
    </div>
    <div className="layout"><aside><div className="panel">
      <div className="row"><strong>{new Date(y,m-1,1).toLocaleDateString(t('day')==='Day'?'en':'zh-CN',{year:'numeric',month:'long'})}</strong><button aria-label={t('prev')} onClick={()=>shift(-1)}>‹</button><button onClick={()=>open('day',local())}>{t('today')}</button><button aria-label={t('next')} onClick={()=>shift(1)}>›</button></div>
      <div className="grid">{[...'日一二三四五六'].map(s=><span key={s}>{s}</span>)}
        {Array.from({length:new Date(y,m-1,1).getDay()},(_,i)=><span key={i}/>)}
        {Array.from({length:new Date(y,m,0).getDate()},(_,i)=>{
          const d=`${month}-${pad(i+1)}`, count=counts[d]||0
          return <button key={d} title={`${d} · ${count} ${t('count')}`} data-count={count} className={`${today===d?'today':''} ${date===d&&mode==='day'?'active':''}`} onClick={()=>open('day',d)}>{i+1}</button>
        })}</div>
      <p>{t('month')} <b>{days.length}</b> {t('days')} <span/> <b>{days.reduce((sum,d)=>sum+counts[d],0)}</b> {t('count')}</p>
      </div>
      {[...topics].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k])=>chip(k))}</aside>
      <main><div className="journalHead"><div className="segments">{['day','all','star','trash'].map(k=><button key={k} aria-pressed={mode===k} className={mode===k?'active':''} onClick={()=>open(k)}>{t(k)}</button>)}</div>
        <h3>{mode==='day'?new Date(date+'T12:00:00').toLocaleDateString(t('day')==='Day'?'en':'zh-CN',{month:'long',day:'numeric',weekday:'short',year:date.slice(0,4)!==today.slice(0,4)?'numeric':undefined}):t(mode)} {tag&&<button className="tag" onClick={()=>filter('')}>{tag} ×</button>}<small>{list.length} {t('count')}</small></h3>
        </div>
        {db&&!list.length&&<div className="empty"><svg width="124" height="72" viewBox="0 0 124 72" aria-hidden="true"><circle cx="64" cy="31" r="21" fill="#efb460"/><path d="M4 49Q30 19 64 43T120 40V53H4Z" fill="currentColor" opacity=".32"/><path d="M10 53Q39 58 71 41T114 52Z" fill="currentColor"/><path d="M32 60H92M49 66H75" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>{t('empty')}{mode==='day'&&<button onClick={()=>{setTarget(date===today?'':date);input.current?.focus()}}>＋ {t('save').replace(' ↵','')} · {date}</button>}</div>}
        {list.slice(0,limit).map(n=><article key={n.id}>
          {edit?.id===n.id?<><textarea value={edit.content} onChange={e=>change({...edit,content:e.target.value})}/>
            <div className="row"><input type="date" value={edit.date} onChange={e=>change({...edit,date:e.target.value})}/><button onClick={()=>change(null)}>{t('cancel')}</button>
            <button disabled={busy||!edit.content.trim()||!edit.date} onClick={()=>update(n,edit,()=>{change(null);open('day',edit.date)})}>{t('update')}</button></div></>:<>
          <div className="row"><button onClick={()=>open('day',n.date)}>{mode!=='day'&&n.date+' '}{time(n)}</button>
            {n.deletedAt?<button disabled={busy} onClick={()=>update(n,{deletedAt:null})}>{t('undo')}</button>:<>
            <button className="favorite" aria-pressed={n.isFavorite} title={t('star')} disabled={busy} onClick={()=>update(n,{isFavorite:!n.isFavorite})}>{n.isFavorite?'★':'☆'}</button>
            <button onClick={async()=>{try{await navigator.clipboard.writeText(n.content);tell(t('copied'))}catch(e){fail(e.message)}}}>{t('copy')}</button>
            <button disabled={busy||!!edit} onClick={()=>setJob({note:n,range:n.date,entries:[{date:n.date,content:n.content}]})}>✦ {t('polish')}</button>
            <button disabled={busy} onClick={()=>change(n)}>{t('edit')}</button>
            <button disabled={busy} onClick={()=>update(n,{deletedAt:new Date().toISOString()})}>{t('remove')}</button></>}
          </div><p>{n.content.split(/(#[\p{L}\p{N}_-]+)/gu).map((part,i)=>i%2?<button key={i} className="inlineTag" onClick={()=>open('all',date,'',part)}>{part}</button>:part)}</p></>}
        </article>)}
        {limit<list.length&&<button onClick={()=>show(limit+60)}>{t('more')}</button>}
      </main></div></div></div>
}
const plugin={inject:['slots','locale','connection'],apply(ctx){
  const ns=id+'-page'
  Object.assign(words,{weekly:'生成周报',polish:'AI 优化语言',privacy:'生成时会将以上内容发送至 Harness 默认模型，可能产生费用。关闭窗口不会撤销已发送的请求。',preview:'可编辑的 AI 草稿',generate:'开始生成',working:'正在生成…',adopt:'放入编辑框',emptyWeek:'所选日期所在周没有记录',closeAI:'关闭',manual:'请手动选择并复制文本。'})
  words.jsonMode='JSON 兼容模式 · 记录保存在本机，SQLite 可用后自动迁移。'
  words.pendingMode='JSON 兼容模式 · 旧数据库暂不可读，当前仅显示和备份兼容模式下的记录。SQLite 恢复后自动合并。'
  ctx.effect(()=>ctx.locale.register(ns,'zh',words))
  ctx.effect(()=>ctx.locale.register(ns,'en',{...words,title:'Shiguang',save:'Save ↵',day:'Day',all:'All',trash:'Trash',star:'Favorites',search:'Search notes',prompt:'Write a note…',hint:'Shift + Enter for a new line',edit:'Edit',remove:'Delete',copy:'Copy',undo:'Restore',backup:'Backup',restore:'Import',export:'Export list',back:'Today',update:'Save',cancel:'Cancel',empty:'No notes',reload:'Reload',today:'Today',date:'Note date',merge:'Import only missing entries?',invalid:'Invalid backup',month:'This month',days:'days',count:'notes',next:'Next month',prev:'Previous month',copied:'Copied',more:'Show more'}))
  const t=ctx.locale.bind(ns)
  const rpc=data=>ctx.connection.rpc.call('/dsh-shiguang','notes',data)
  ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id,order:8,label:()=>t('title')},Icon))
  ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:id},()=> <Page t={t} rpc={rpc}/>))
}}
