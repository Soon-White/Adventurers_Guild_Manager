import {jobs,templates,traits} from './content'
import type {State} from './model'

type RecordValue={revision:number; state:State|null}
const empty:RecordValue={revision:0,state:null}
let connection:Promise<IDBDatabase>|undefined
function database() {
  return connection??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('adventurers-guild-manager',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('guild')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function transaction(update:(record:RecordValue)=>State|null|undefined):Promise<RecordValue> {
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('guild','readwrite')
    const store=tx.objectStore('guild')
    const request=store.get('save')
    let record=empty
    request.onsuccess=()=>{
      try {
        record=request.result??empty
        const next=update(record)
        if(next!==undefined) {
          record={revision:record.revision+1,state:next}
          store.put(record,'save')
        }
      } catch(error) {
        tx.abort()
        reject(error)
      }
    }
    tx.oncomplete=()=>resolve(record)
    tx.onabort=()=>reject(tx.error??new Error('저장 트랜잭션이 중단되었습니다.'))
    tx.onerror=()=>reject(tx.error)
  })
}
const object=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v)
const number=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number' && Number.isSafeInteger(v) && v>=min && v<=max
const str=(v:unknown):v is string=>typeof v==='string' && v.length>0
const strings=(v:unknown):v is string[]=>Array.isArray(v) && v.every(str)
const bool=(v:unknown)=>typeof v==='boolean'
const allNumbers=(v:Record<string,unknown>,keys:string[])=>keys.every(k=>number(v[k]))
function member(v:unknown) {
  return object(v) && str(v.name) && str(v.job) && Object.hasOwn(jobs,v.job) && number(v.id,1) &&
    allNumbers(v,['age','joined','wins','losses','wage','fee','treatmentEnd','xp']) &&
    number(v.level,1) && number(v.rank,0,6) && number(v.injury,0,3) && number(v.fatigue,0,100) && number(v.morale,0,100) &&
    number(v.maxHP,1) && number(v.hp,0,v.maxHP) && number(v.maxMP,1) && number(v.mp,0,v.maxMP) &&
    Array.isArray(v.stats) && v.stats.length===8 && v.stats.every(n=>number(n,1)) &&
    strings(v.traits) && v.traits.length>=1 && v.traits.length<=2 && v.traits.every(t=>traits.includes(t)) &&
    ['대기','파견','휴식','치료','사망'].includes(String(v.status)) &&
    (v.status==='사망'?object(v.death)&&number(v.death.at)&&str(v.death.cause):v.death===undefined)
}
function result(v:unknown) {
  return object(v) && str(v.title) && bool(v.success) && allNumbers(v,['at','reward','loot']) &&
    ['party','logs','levels','injuries','deaths'].every(k=>strings(v[k]))
}
export function importSave(raw:string):State {
  const v:unknown=JSON.parse(raw)
  const valid=object(v) && v.version===1 && str(v.name) && v.name.trim().length>0 && v.name.length<=32 &&
    allNumbers(v,['minute','savedAt','gold','debt','fame']) && number(v.minute,0,1000000000) &&
    number(v.rank,0,6) && number(v.nextId,1) && number(v.rng,1,0xffffffff) && bool(v.stopped) &&
    typeof v.remainder==='number' && v.remainder>=0 && v.remainder<1 &&
    object(v.policy) && ['dispatch','rest','heal','stopOnDeath','offline'].every(k=>bool((v.policy as Record<string,unknown>)[k])) &&
    number(v.policy.minChance,0,100) && number(v.policy.minHP,0,100) && number(v.policy.maxFatigue,0,100) && number(v.policy.reserve) &&
    Array.isArray(v.roster) && v.roster.every(member) && Array.isArray(v.market) && v.market.length<=3 && v.market.every(member) &&
    Array.isArray(v.quests) && Array.isArray(v.active) && [...v.quests,...v.active].every(q=>object(q) &&
      number(q.id,1) && number(q.template,0,templates.length-1) && allNumbers(q,['expires','ends']) &&
      Array.isArray(q.party) && q.party.length<=3 && q.party.every(id=>number(id,1)) && ['공격적','균형','생존 우선'].includes(String(q.tactic))) &&
    Array.isArray(v.results) && v.results.every(result) &&
    Array.isArray(v.events) && v.events.every(e=>object(e)&&number(e.at)&&str(e.text)) &&
    Array.isArray(v.ledger) && v.ledger.every(e=>object(e)&&number(e.at)&&str(e.label)&&
      number(e.amount,Number.MIN_SAFE_INTEGER)&&number(e.debt,Number.MIN_SAFE_INTEGER)) &&
    Array.isArray(v.reports) && v.reports.every(r=>object(r)&&allNumbers(r,['elapsed','applied','minutes','from','to','income','expenses'])&&
      bool(r.stopped)&&Array.isArray(r.results)&&r.results.every(result))
  if(!valid) throw new Error('게임 데이터가 손상되었거나 지원하지 않는 백업입니다.')
  const s=v as unknown as State
  const ids=[...s.roster,...s.market,...s.quests,...s.active].map(entry=>entry.id)
  const assigned=s.active.flatMap(q=>q.party)
  const dispatched=s.roster.filter(a=>a.status==='파견')
  if(new Set(ids).size!==ids.length || ids.some(id=>id>=s.nextId) || s.roster.filter(a=>a.status!=='사망').length>5 ||
    s.market.some(a=>a.status!=='대기') || s.quests.some(q=>q.party.length || q.ends!==0 || q.expires<=s.minute) ||
    s.active.some(q=>!q.party.length || q.ends<=s.minute) || new Set(assigned).size!==assigned.length ||
    assigned.length!==dispatched.length || assigned.some(id=>!dispatched.some(a=>a.id===id)) ||
    s.roster.some(a=>a.status==='치료' && (a.treatmentEnd<=s.minute || !a.injury))) {
    throw new Error('백업의 의뢰 또는 모험가 상태가 일치하지 않습니다.')
  }
  return s
}
export function exportSave(state:State) {
  const link=document.createElement('a')
  const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}))
  link.href=url
  link.download='guild-save-v0.1.0.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
