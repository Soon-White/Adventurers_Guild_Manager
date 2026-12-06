import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {enemies,kinds,ranks,stats,templates} from './content'
import {assign,availableFunds,clock,dismiss,eligible,estimate,healCost,hire,newGame,rest,treat,upkeep,xpNeeded} from './engine'
import {calendar,DAY,speeds,type Adventurer,type Policy,type Quest,type Report,type Result,type State,type Tactic} from './model'
import {exportSave,importSave,transaction} from './storage'
import './style.css'

const tabs=['길드','모험가','의뢰','재정','기록'] as const
const paths=['M3 21V8l9-5 9 5v13M2 21h20M9 21v-7h6v7','M4 20l15-15m-5 0h5v5M3 14l7 7m-5-2-2 2','M5 4h14v16H5zM8 9h8m-8 4h8m-8 4h5','M3 8c0-2 4-4 9-4s9 2 9 4-4 4-9 4-9-2-9-4Zm0 0v8c0 2 4 4 9 4s9-2 9-4V8M3 12c0 2 4 4 9 4s9-2 9-4','M4 5h7l1 2 1-2h7v14h-7l-1 2-1-2H4zM12 7v14']
function Icon({index=0}:{index?:number}) {return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[index]}/></svg>}
const gold=(n:number)=>n.toLocaleString('ko-KR')+' G'
const length=(m:number)=>[m>=1440?`${Math.floor(m/1440)}일`:'',m%1440>=60?`${Math.floor(m%1440/60)}시간`:'',m%60||m===0?`${m%60}분`:''].filter(Boolean).join(' ')
const injuries=['정상','경상','중상','치명상']
const stamp=(m:number)=>{const d=calendar(m);return `${d.date} ${d.time}`}
function Panel({title,children}:{title:string;children:ReactNode}) {return <section className="panel"><h2>{title}</h2>{children}</section>}
function Meter({label,value,max}:{label:string;value:number;max:number}) {return <label className="meter"><span>{label}<b>{value} / {max}</b></span><progress value={value} max={max}/></label>}
function Results({records}:{records:Result[]}) {
  return records.length?<div className="stack">{records.slice().reverse().map((r,i)=><details className="item" key={i}><summary><span className={r.success?'positive':'danger'}>{r.success?'성공':'실패'}</span> · {r.title}</summary><small>{stamp(r.at)} · {r.party.join(', ')}</small><p>보상 {gold(r.reward)} · 전리품 {gold(r.loot)}</p>
    {r.levels.length>0&&<p>성장 · {r.levels.join(', ')}</p>}{r.injuries.length>0&&<p>부상 · {r.injuries.join(', ')}</p>}{r.deaths.length>0&&<p className="danger">사망 · {r.deaths.join(', ')}</p>}
    <ol className="log">{r.logs.map((line,j)=><li key={j}>{line}</li>)}</ol></details>)}</div>:<p className="muted">완료된 의뢰가 없습니다.</p>
}
function ReportView({r}:{r:Report}) {
  const wins=r.results.filter(x=>x.success).length
  return <><p>미접속 {length(Math.floor(r.elapsed/60000))} · 반영된 게임 시간 {length(r.minutes)}</p>
    {r.applied<r.elapsed&&<p>미반영 현실 시간 {length(Math.floor((r.elapsed-r.applied)/60000))}</p>}
    <p>완료 {r.results.length}건 · 성공 {wins} · 실패 {r.results.length-wins}</p>
    <p>획득 {gold(r.income)} · 지출 {gold(r.expenses)} · 순이익 {gold(r.income-r.expenses)}</p>
    <p>레벨 상승 {r.results.flatMap(x=>x.levels).join(', ')||'없음'}</p>
    <p>부상 {r.results.flatMap(x=>x.injuries).join(', ')||'없음'} · 사망 {r.results.flatMap(x=>x.deaths).join(', ')||'없음'}</p>
    <p>자동 운영 중단 {r.stopped?'발생':'없음'}</p>
  </>
}
type Edit=(s:State)=>void
type Confirm={title:string;content:ReactNode; action:()=>void; label:string}
const policyLabels={dispatch:'자동 의뢰 수락 및 파견',rest:'자동 휴식',heal:'자동 치료',stopOnDeath:'사망 시 자동 파견 중단',offline:'미접속 진행'} as const
function App() {
  const [s,setState]=useState<State|null>(null)
  const [ready,setReady]=useState(false)
  const [notice,setNotice]=useState('')
  const [tab,setTab]=useState<typeof tabs[number]>('길드')
  const [speed,setSpeed]=useState(1)
  const [name,setName]=useState('')
  const [confirm,setConfirm]=useState<Confirm>()
  const [report,setReport]=useState<Report>()
  const [quest,setQuest]=useState<number>()
  const [party,setParty]=useState<number[]>([])
  const [tactic,setTactic]=useState<Tactic>('균형')
  const [worker,setWorker]=useState<ServiceWorker|null>(null)
  const revision=useRef(0)
  const speedRef=useRef(1)
  const queue=useRef(Promise.resolve())
  const hidden=useRef(document.hidden)
  const file=useRef<HTMLInputElement>(null)
  const modal=useRef<HTMLDialogElement>(null)

  function run(edit?:Edit,offline=false,next?:State,targetSpeed=speedRef.current) {
    const instant=Date.now()
    const task=queue.current.then(async()=>{
      let digest:Report|undefined
      let changedElsewhere=false
      const record=await transaction(current=>{
        if(current.revision!==revision.current && ready && (edit||next)) {
          changedElsewhere=true
          return
        }
        if(next) return next
        if(!current.state) return
        const state=current.state
        digest=clock(state,instant,targetSpeed,offline)
        edit?.(state)
        return state
      })
      revision.current=record.revision
      setState(record.state)
      if(digest) setReport(digest)
            if(changedElsewhere) setNotice('다른 탭에서 저장이 갱신되었습니다. 변경을 다시 선택해 주세요.')
      return record
    })
    queue.current=task.then(()=>{}).catch(error=>setNotice(error instanceof Error?error.message:'저장에 실패했습니다.'))
    return task
  }
  useEffect(()=>{
    void run(undefined,true).then(()=>setReady(true)).catch(()=>{})
    if(!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let registration:ServiceWorkerRegistration|undefined
    const check=()=>{if(registration?.waiting && navigator.serviceWorker.controller) setWorker(registration.waiting)}
    let reload=false
    const changed=()=>{if(reload) location.reload()}
    navigator.serviceWorker.addEventListener('controllerchange',changed)
    navigator.serviceWorker.register(new URL('./sw.js',location.href)).then(r=>{
      registration=r
      check()
      r.addEventListener('updatefound',()=>r.installing?.addEventListener('statechange',check))
    }).catch(()=>setNotice('오프라인 앱 파일을 준비하지 못했습니다.'))
    const update=()=>{if(!document.hidden) void registration?.update().catch(()=>{})}
    document.addEventListener('visibilitychange',update)
    const onUpdate=()=>{reload=true}
    window.addEventListener('guild-update',onUpdate)
    return ()=>{
      document.removeEventListener('visibilitychange',update)
      window.removeEventListener('guild-update',onUpdate)
      navigator.serviceWorker.removeEventListener('controllerchange',changed)
    }
  },[])
  useEffect(()=>{
    if(!ready) return
    const tick=()=>{if(!document.hidden) void run().catch(()=>{})}
    const timer=setInterval(tick,speed===0?5000:1250)
    const visibility=()=>{
      const was=hidden.current
      hidden.current=document.hidden
      void run(undefined,was && !document.hidden).catch(()=>{})
    }
    const leave=()=>{if(!document.hidden) void run().catch(()=>{})}
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',leave)
    return ()=>{
      clearInterval(timer)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',leave)
    }
  },[ready,speed])
  useEffect(()=>{
    if(confirm&&!modal.current?.open) modal.current?.showModal()
    if(!confirm&&modal.current?.open) modal.current.close()
  },[confirm])
  const change=(edit:Edit)=>void run(edit).catch(()=>{})
  const selectTab=(next:typeof tabs[number])=>{setTab(next);window.scrollTo(0,0)}
  const create=(event:FormEvent)=>{event.preventDefault();if(name.trim()) void run(undefined,false,newGame(name)).catch(()=>{})}
  const setPolicy=(key:keyof Policy,value:number|boolean)=>change(state=>{
    state.policy={...state.policy,[key]:value}
    if(key==='dispatch' && value) state.stopped=false
  })
  const importFile=async(selected?:File)=>{
    if(!selected) return
    try {
      const backup=importSave(await selected.text())
      setConfirm({title:'백업 불러오기',content:<p>‘{backup.name}’의 백업으로 현재 게임을 교체할까요?</p>,label:'백업 불러오기',action:()=>{
        backup.savedAt=Date.now()
        void run(undefined,false,backup).catch(()=>{})
        setReport(undefined)
      }})
    } catch(error) {setNotice(error instanceof Error?error.message:'백업을 읽을 수 없습니다.')}
  }
  const selected=s?.quests.find(q=>q.id===quest)
  const targetParty=s?.roster.filter(a=>party.includes(a.id)&&eligible(a))??[]
  const now=calendar(s?.minute??0)
  const roster=s?.roster.filter(a=>a.status!=='사망')??[]
  const formatQuest=(q:Quest)=>templates[q.template]
  const commands=<><button onClick={()=>file.current?.click()}>백업 불러오기</button>{s&&<button onClick={()=>void run().then(record=>record&&exportSave(record.state??s)).catch(()=>{})}>JSON 백업 저장</button>}</>
  return <div className="shell">
    <header className="mast"><div className="crest"><Icon/></div><div><span className="eyebrow">변방 마을 · 길드 회관</span><strong>모험가 길드 매니저</strong></div><span className="version">v0.1.0</span></header>
    {notice&&<div role="status" className="notice"><span>{notice}</span><button onClick={()=>setNotice('')}>닫기</button></div>}
    {worker&&<div className="notice"><span>새 버전을 사용할 수 있습니다.</span><button onClick={()=>void run().then(()=>{window.dispatchEvent(new Event('guild-update'));worker.postMessage('ACTIVATE')}).catch(()=>{})}>업데이트</button></div>}
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={e=>{void importFile(e.target.files?.[0]);e.target.value=''}}/>
    {!ready?<main><p>길드 기록을 불러오는 중…</p></main>:!s?<main className="start">
      <div className="start-mark"><Icon/></div><p className="eyebrow">제국력 731년 1월 1일</p><h1>길드의 탄생</h1><p>변방 마을에 길드의 문을 여세요. 세 모험가와 첫 의뢰가 당신을 기다립니다.</p>
      <form onSubmit={create}><label htmlFor="guildName">길드 이름</label><input id="guildName" required maxLength={32} placeholder="길드의 이름을 입력하세요" value={name} onChange={e=>setName(e.target.value)}/><button className="primary">길드 창립</button></form>
      <div className="start-foot">{commands}</div>
    </main>:<main>
      <div className="page-head"><div><p className="eyebrow">{tab==='길드'?'길드 회관':s.name}</p><h1>{tab==='길드'?s.name:tab}</h1></div><span className="rank">{ranks[s.rank]}<small>길드 등급</small></span></div>
      {report&&<Panel title="미접속 보고서"><ReportView r={report}/><button onClick={()=>setReport(undefined)}>보고서 닫기</button></Panel>}
      {tab==='길드'&&<>
        <section className="hero"><div className="hero-meta"><span className="eyebrow">길드 시계</span><span className="clock">{now.time}</span></div><h2>{now.date}</h2><div className="speeds" aria-label="시간 배속">{speeds.map(n=><button key={n} aria-pressed={speed===n} onClick={()=>{const old=speedRef.current;speedRef.current=n;setSpeed(n);void run(undefined,false,undefined,old).catch(()=>{})}}>{n?n+'×':'정지'}</button>)}</div></section>
        <div className="metrics"><div><small>보유 자금</small><strong>{gold(s.gold)}</strong></div><div><small>명성</small><strong>{s.fame}</strong></div><div><small>모험가</small><strong>{roster.length} / 5</strong></div></div>
        <Panel title="길드 현황"><div className="row"><span>대기 {roster.filter(eligible).length}명 · 파견 {roster.filter(a=>a.status==='파견').length}명</span><button onClick={()=>selectTab('의뢰')}>의뢰 보기</button></div></Panel>
        <Panel title="진행 중인 의뢰"><Active state={s}/></Panel>
        <Panel title="최근 사건"><ul className="events">{s.events.slice(-5).reverse().map((e,i)=><li key={i}><small>{calendar(e.at).time}</small>{e.text}</li>)}</ul></Panel>
        <Panel title="자동 운영 설정">
          {s.stopped&&<p className="danger">사망으로 자동 파견이 중단되었습니다.</p>}
          {Object.entries(policyLabels).map(([key,label])=><label className="setting" key={key}>{label}<input type="checkbox" checked={s.policy[key as keyof typeof policyLabels]} onChange={e=>setPolicy(key as keyof Policy,e.target.checked)}/></label>)}
          {(['minChance','minHP','maxFatigue','reserve'] as const).map((key,i)=><label className="setting" key={key}>{['최소 예상 성공률 (%)','최소 HP 비율 (%)','최대 피로도','최소 예비 자금 (G)'][i]}<input type="number" min="0" max={i===3?1000000000:100} key={s.policy[key]} defaultValue={s.policy[key]} onBlur={e=>{
            const value=Math.max(0,Math.min(i===3?1000000000:100,Math.trunc(Number(e.target.value)||0)))
            e.target.value=String(value);if(value!==s.policy[key]) setPolicy(key,value)
          }} onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur()}}/></label>)}
        </Panel>
        <Panel title="저장 관리"><div className="actions">{commands}<button className="outline-danger" onClick={()=>setConfirm({title:'신규 게임 시작',content:<p>현재 길드와 모든 기록을 삭제하고 새 길드를 만들까요?</p>,label:'현재 길드 삭제',action:()=>{void transaction(current=>current.revision===revision.current?null:undefined).then(record=>{revision.current=record.revision;setState(record.state);setName('');setReport(undefined)}).catch(()=>setNotice('초기화에 실패했습니다.'))}})}>신규 게임 / 초기화</button></div></Panel>
      </>}
      {tab==='모험가'&&<>
        <Panel title={`길드원 · ${roster.length} / 5`}>{roster.length===0&&<p>고용 시장에서 새 모험가를 영입할 수 있습니다.</p>}{roster.map(a=><Member key={a.id} a={a}><div className="actions">
          {['대기','휴식'].includes(a.status)&&<button onClick={()=>change(state=>{const member=state.roster.find(x=>x.id===a.id);if(member) rest(member)})}>{a.status==='휴식'?'휴식 종료':'휴식'}</button>}
          {a.injury>0&&['대기','휴식'].includes(a.status)&&<button disabled={availableFunds(s)<healCost(a)} onClick={()=>change(state=>{const member=state.roster.find(x=>x.id===a.id);if(member) treat(state,member)})}>치료 · {gold(healCost(a))}</button>}
          {!['파견','치료'].includes(a.status)&&<button className="outline-danger" onClick={()=>setConfirm({title:'모험가 해고',content:<p>{a.name}을(를) 길드에서 해고할까요?</p>,label:'해고',action:()=>change(state=>{if(!dismiss(state,a.id)) setNotice('현재 해고할 수 없습니다.')})})}>해고</button>}
        </div></Member>)}</Panel>
        <Panel title="고용 시장"><p className="muted">다음 갱신까지 {length(3*DAY-s.minute%(3*DAY))}</p>{s.market.map(a=><Member key={a.id} a={a} candidate><button className="primary" disabled={roster.length>=5 || availableFunds(s)<a.fee} onClick={()=>change(state=>{if(!hire(state,a.id)) setNotice('고용 조건을 확인해 주세요.')})}>고용 · {gold(a.fee)}</button></Member>)}</Panel>
      </>}
      {tab==='의뢰'&&<>
        <Panel title="의뢰 게시판"><div className="quest-grid">{s.quests.map(q=>{
          const t=formatQuest(q)
          return <article className="quest item" key={q.id}><div className="row"><span className="eyebrow">{kinds[t[2]]}</span><span className="badge">{ranks[t[3]]}급</span></div><h3>{t[0]}</h3><p>{t[1]}</p><p className={t[5]>=4?'danger':'muted'}>위험도 {t[5]}/5 · 권장 {t[4]}명 / 최대 3명</p><small>소요 {length(t[6])} · 기한 {length(q.expires-s.minute)} · 경험치 {t[8]}</small><p className="muted">예상 적 · {t[9].map(i=>enemies[i].name).join(', ')||'없음'}</p><div className="row"><b>{gold(t[7])}</b><button onClick={()=>{setQuest(q.id);setParty([]);setTactic('균형')}}>파견 준비</button></div></article>
        })}</div></Panel>
        {selected&&<dialog open className="dispatch" aria-label="파견 준비"><form onSubmit={e=>{e.preventDefault();const id=selected.id;change(state=>{if(!assign(state,id,targetParty.map(a=>a.id),tactic)) setNotice('의뢰 기한과 참가자의 상태를 확인해 주세요.')});setQuest(undefined)}}>
          <h2>{formatQuest(selected)[0]}</h2><p>예상 성공률 <b>{estimate(selected,targetParty)}%</b> · 위험도 {formatQuest(selected)[5]}/5</p>
          <p className="muted">대기 중인 정상 모험가 1~3명을 선택하세요.</p>
          {roster.filter(eligible).map(a=><label key={a.id} className="setting">{a.name} · {a.job}<input type="checkbox" checked={party.includes(a.id)} disabled={!party.includes(a.id)&&party.length===3} onChange={e=>setParty(e.target.checked?[...party,a.id]:party.filter(id=>id!==a.id))}/></label>)}
          <label className="setting">전투 방침<select value={tactic} onChange={e=>setTactic(e.target.value as Tactic)}>{['공격적','균형','생존 우선'].map(v=><option key={v}>{v}</option>)}</select></label>
          <div className="actions"><button type="button" onClick={()=>setQuest(undefined)}>취소</button><button className="primary" disabled={!targetParty.length}>파견 확정</button></div>
        </form></dialog>}
        <Panel title="진행 중인 의뢰"><Active state={s}/></Panel><Panel title="완료된 의뢰"><Results records={s.results}/></Panel>
      </>}
      {tab==='재정'&&<>
        <div className="metrics"><div><small>보유 자금</small><strong>{gold(s.gold)}</strong></div><div><small>예상 일일 유지비</small><strong>{gold(upkeep(s))}</strong></div><div><small>연체금</small><strong className={s.debt?'danger':''}>{gold(s.debt)}</strong></div></div>
        <Panel title="오늘의 수입 및 지출">{(()=>{const entries=s.ledger.filter(e=>Math.floor(e.at/DAY)===Math.floor(s.minute/DAY));return <p>수입 {gold(entries.reduce((n,e)=>n+Math.max(0,e.amount),0))} · 지출 {gold(entries.reduce((n,e)=>n+Math.max(0,-e.amount),0))}</p>})()}</Panel>
        <Panel title="재정 장부"><ul className="events">{s.ledger.slice().reverse().map((e,i)=><li key={i}><div>{e.label}<small>{stamp(e.at)}{e.debt>0?' · 연체 '+gold(e.debt):''}</small></div><strong className={e.amount>=0?'positive':'danger'}>{e.amount>0?'+':''}{gold(e.amount)}</strong></li>)}</ul></Panel>
      </>}
      {tab==='기록'&&<>
        <Panel title="추모 기록">{s.roster.filter(a=>a.death).length===0?<p className="muted">기록된 사망자가 없습니다.</p>:s.roster.filter(a=>a.death).map(a=><article className="item" key={a.id}><h3>{a.name} · {a.job}</h3><p>{ranks[a.rank]}급 · Lv.{a.level} · 활동 {length(a.death!.at-a.joined)}</p><p>{a.death!.cause} · 성공 {a.wins} / 실패 {a.losses}</p></article>)}</Panel>
        <Panel title="의뢰 및 성장 기록"><Results records={s.results}/></Panel>
        <Panel title="미접속 기록">{s.reports.length?s.reports.slice().reverse().map((r,i)=><details className="item" key={i}><summary>{stamp(r.to)} · 완료 {r.results.length}건</summary><ReportView r={r}/><Results records={r.results}/></details>):<p className="muted">미접속 보고서가 없습니다.</p>}</Panel>
        <Panel title="주요 사건"><ul className="events">{s.events.slice().reverse().map((e,i)=><li key={i}><small>{stamp(e.at)}</small>{e.text}</li>)}</ul></Panel>
      </>}
    </main>}
    {s&&<nav aria-label="길드 메뉴">{tabs.map((t,i)=><button className={tab===t?'active':''} aria-current={tab===t?'page':undefined} key={t} onClick={()=>selectTab(t)}><Icon index={i}/>{t}</button>)}</nav>}
    <dialog ref={modal} onCancel={()=>setConfirm(undefined)}>{confirm&&<><h2>{confirm.title}</h2>{confirm.content}<div className="actions"><button onClick={()=>setConfirm(undefined)}>취소</button><button className="primary" onClick={()=>{confirm.action();setConfirm(undefined)}}>{confirm.label}</button></div></>}</dialog>
  </div>
}
function Member({a,children,candidate=false}:{a:Adventurer;children:ReactNode;candidate?:boolean}) {
  return <details className="item member"><summary><b>{a.name}</b> · {a.job} · Lv.{a.level} <span className="badge">{ranks[a.rank]}급</span></summary>
    <p>{a.age}세 · {a.traits.join(' · ')} · 일일 급여 {gold(a.wage)}</p>
    {candidate?<p>고용 비용 {gold(a.fee)}</p>:<><p>{a.status} · {injuries[a.injury]} · 사기 {a.morale} · 입단 {calendar(a.joined).date}</p><p>성공 {a.wins} · 실패 {a.losses}</p><Meter label="HP" value={a.hp} max={a.maxHP}/><Meter label="MP" value={a.mp} max={a.maxMP}/><Meter label="피로" value={a.fatigue} max={100}/><Meter label="경험치" value={a.xp} max={xpNeeded(a)}/></>}
    <dl className="attributes">{stats.map((label,i)=><div key={label}><dt>{label}</dt><dd>{a.stats[i]}</dd></div>)}</dl>
    {children}</details>
}
function Active({state}:{state:State}) {
  return state.active.length?<div className="stack">{state.active.map(q=><article className="item" key={q.id}><h3>{templates[q.template][0]}</h3><p>{q.party.map(id=>state.roster.find(a=>a.id===id)?.name).join(', ')} · {q.tactic}</p><Meter label={`남은 시간 ${length(q.ends-state.minute)}`} value={templates[q.template][6]-(q.ends-state.minute)} max={templates[q.template][6]}/></article>)}</div>:<p className="muted">진행 중인 의뢰가 없습니다.</p>
}
createRoot(document.getElementById('root')!).render(<App/>)
