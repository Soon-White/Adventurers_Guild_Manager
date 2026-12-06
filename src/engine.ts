import {combat} from './combat'
import {jobs,templates,traits} from './content'
import {DAY,DAY_MS,OFFLINE_CAP,clamp,rand,type Adventurer,type Quest,type Result,type State,type Tactic} from './model'

const names=['아델','루네','세린','이안','카일','미라','엘린','로웬','다온','타엘','리브','노아']
const jobNames=Object.keys(jobs)
const pick=<T>(state:State,values:T[])=>values[Math.floor(rand(state)*values.length)]
const living=(state:State)=>state.roster.filter(a=>a.status!=='사망')
const event=(state:State,text:string)=>state.events.push({at:state.minute,text})
export const upkeep=(state:State)=>20+living(state).reduce((sum,a)=>sum+a.wage,0)
export const eligible=(a:Adventurer)=>a.status==='대기' && a.injury===0 && a.hp>0
export const xpNeeded=(a:Adventurer)=>40+a.level*24+Math.max(0,a.level-4)**2*13
export const healCost=(a:Adventurer)=>a.injury*24

function member(state:State,job=pick(state,jobNames),name=pick(state,names),level=1):Adventurer {
  const attributes=jobs[job].base.map((base,i)=>base+jobs[job].growth[i]*(level-1))
  const first=pick(state,traits)
  const personal=rand(state)<.45?[first,pick(state,traits.filter(t=>t!==first))]:[first]
  const maxHP=24+attributes[2]*3+(personal.includes('강인함')?9:0)
  const maxMP=6+attributes[4]*2
  return {id:state.nextId++,name,job,age:18+Math.floor(rand(state)*23),level,rank:level>=3?1:0,xp:0,
    stats:attributes,traits:personal,joined:state.minute,wins:0,losses:0,status:'대기',hp:maxHP,maxHP,mp:maxMP,maxMP,
    fatigue:0,morale:72,injury:0,wage:level>=3?15:10,fee:150+Math.floor(rand(state)*201)+(level-1)*25,treatmentEnd:0}
}

function refreshMarket(state:State) {
  const pool=[...names]
  state.market=Array.from({length:3},()=>member(state,pick(state,jobNames),pool.splice(Math.floor(rand(state)*pool.length),1)[0],1+Math.floor(rand(state)*3)))
}
function generate(state:State) {
  state.quests=state.quests.filter(q=>q.expires>state.minute)
  const choices=templates.map((_,i)=>i).filter(i=>state.quests.every(q=>q.template!==i))
  for(const rank of [0,0,1,2]) {
    const available=choices.filter(i=>templates[i][3]===rank)
    if(!available.length) continue
    const template=pick(state,available)
    choices.splice(choices.indexOf(template),1)
    state.quests.push({id:state.nextId++,template,expires:state.minute+DAY*2,party:[],ends:0,tactic:'균형'})
  }
}
export function newGame(name:string,now=Date.now(),seed=now):State {
  const state:State={version:1,name:name.trim().slice(0,32),minute:0,savedAt:now,remainder:0,rng:(seed>>>0)||1,nextId:1,
    gold:3000,debt:0,fame:0,rank:0,roster:[],market:[],quests:[],active:[],results:[],ledger:[],events:[],stopped:false,reports:[],
    policy:{dispatch:false,minChance:75,minHP:70,maxFatigue:50,reserve:300,rest:true,heal:false,stopOnDeath:true,offline:true}}
  state.roster=[member(state,'검사','아델'),member(state,'마법사','루네'),member(state,'정찰병','세린')]
  state.ledger.push({at:0,label:'길드 창립 자금',amount:3000,debt:0})
  event(state,'변방 마을에서 길드가 문을 열었습니다.')
  refreshMarket(state)
  generate(state)
  return state
}
function money(state:State,label:string,amount:number) {
  const paid=amount<0?Math.min(state.gold,-amount):-amount
  const outstanding=amount<0?-amount-paid:0
  state.gold-=paid
  state.debt+=outstanding
  state.ledger.push({at:state.minute,label,amount:paid===0?0:-paid,debt:outstanding})
  if(amount>0 && state.debt>0) {
    const repayment=Math.min(state.gold,state.debt)
    state.gold-=repayment
    state.debt-=repayment
    state.ledger.push({at:state.minute,label:'연체금 상환',amount:-repayment,debt:-repayment})
  }
}
export const availableFunds=(s:State)=>s.debt?0:Math.max(0,s.gold-s.policy.reserve)
export function hire(state:State,id:number) {
  const a=state.market.find(a=>a.id===id)
  if(!a || living(state).length>=5 || availableFunds(state)<a.fee) return false
  money(state,`${a.name} 고용`,-a.fee)
  state.roster.push({...a,joined:state.minute})
  state.market=state.market.filter(a=>a.id!==id)
  event(state,`${a.name} 입단`)
  return true
}
export function dismiss(state:State,id:number) {
  const a=state.roster.find(a=>a.id===id)
  if(!a || a.status==='파견' || a.status==='사망' || a.status==='치료') return false
  state.roster=state.roster.filter(a=>a.id!==id)
  event(state,`${a.name} 해고`)
  return true
}
export function rest(a:Adventurer) {
  if(a.status==='대기' || a.status==='휴식') a.status=a.status==='대기'?'휴식':'대기'
}
export function treat(state:State,a:Adventurer) {
  if(!a.injury || !['대기','휴식'].includes(a.status) || availableFunds(state)<healCost(a)) return false
  money(state,`${a.name} 치료`,-healCost(a))
  a.status='치료'
  a.treatmentEnd=state.minute+120*a.injury
  return true
}
function aptitude(a:Adventurer,kind:number) {
  const related=[[0,2],[4,5],[0,2],[2,4],[1,5]][kind]
  const affinity=([['검사','마법사'],['정찰병','사제'],['기사','검사'],['기사','사제'],['정찰병','마법사']][kind].includes(a.job)?5:0)
  return related.reduce((total,i)=>total+a.stats[i],0)/2+affinity+a.rank*2-a.fatigue*.13+
    (a.traits.includes('신중함')?2:0)+(a.traits.includes('성실함')?2:0)+
    (a.traits.includes('행운아')?2:0)-(a.traits.includes('불운')?2:0)
}
export function estimate(q:Quest,party:Adventurer[]) {
  if(!party.length) return 0
  const t=templates[q.template]
  const total=party.reduce((sum,a)=>sum+(aptitude(a,t[2])+a.level*1.1)*(.52+.48*a.hp/a.maxHP),0)
  return Math.round(clamp(85+(total-(t[4]*12+t[5]*3+(t[3]===2?14:0)))*2.45,8,98))
}
export function assign(state:State,id:number,ids:number[],tactic:Tactic) {
  const q=state.quests.find(q=>q.id===id && q.expires>state.minute)
  if(!q || ids.length<1 || ids.length>3 || new Set(ids).size!==ids.length) return false
  const party=ids.map(id=>state.roster.find(a=>a.id===id))
  if(party.some(a=>!a || !eligible(a))) return false
  party.forEach(a=>a!.status='파견')
  state.quests=state.quests.filter(item=>item.id!==id)
  state.active.push({...q,party:ids,ends:state.minute+templates[q.template][6],tactic})
  event(state,`${templates[q.template][0]} 파견 · ${party.map(a=>a!.name).join(', ')}`)
  return true
}
function complete(state:State,q:Quest) {
  const t=templates[q.template]
  const party=q.party.map(id=>state.roster.find(a=>a.id===id)!)
  const battle=t[9].length?combat(party,t[9],q.tactic,state):null
  const success=battle?.success??(rand(state)*100<estimate(q,party))
  const result:Result={at:state.minute,title:t[0],party:party.map(a=>a.name),success,reward:0,loot:0,
    logs:battle?.logs??[`현장 판정 · ${success?'성공':'실패'}`],levels:[],injuries:[],deaths:[]}
  party.forEach((a,i)=>{
    a.status='대기'
    const fighter=battle?.allies[i]
    if(fighter) {
      a.hp=fighter.hp
      a.mp=fighter.mp
    }
    if(!fighter && !success && t[5]>=3 && rand(state)<.29) a.hp=Math.max(1,a.hp-Math.ceil(a.maxHP*.43))
    const down=a.hp===0
    if(down || a.hp/a.maxHP<.52) {
      a.injury=down?(t[5]>=4 && !success?3:2):1
      const rescued=success || Boolean(fighter && battle?.allies.some(ally=>ally!==fighter && ally.hp>0 && !ally.fled) && rand(state)<.8)
      const severity=(.035+t[5]*.075+(fighter?.hitsAfterDown??0)*.14)*(rescued?.18:1)*(a.traits.includes('강인함')?.67:1)
      if(down && t[5]>=2 && rand(state)<severity) {
        a.status='사망'
        a.death={at:state.minute,cause:`${t[0]} · ${(fighter?.hitsAfterDown??0)>0?'전투 불능 후 추가 피해':'치명상'}`}
        result.deaths.push(a.name)
        if(state.policy.stopOnDeath) {
          state.stopped=true
          state.policy.dispatch=false
          event(state,'모험가 사망으로 자동 파견을 중단했습니다.')
        }
      } else {
        a.hp=Math.max(1,a.hp)
        result.injuries.push(a.name)
      }
    }
    a.fatigue=clamp(a.fatigue+14+t[5]*5,0,100)
    a.morale=clamp(a.morale+(success?4:-8),15,100)
    if(success) a.wins++
    else a.losses++
    if(a.status==='사망') return
    const modifier=a.traits.includes('천재')?1.23:a.traits.includes('대기만성')?(a.level>=5?1.35:.86):1
    a.xp+=Math.round(t[8]*(success?1:.37)*modifier)
    while(a.xp>=xpNeeded(a)) {
      a.xp-=xpNeeded(a)
      a.level++
      a.stats=a.stats.map((v,i)=>v+jobs[a.job].growth[i])
      a.maxHP=24+a.stats[2]*3+(a.traits.includes('강인함')?9:0)
      a.maxMP=6+a.stats[4]*2
      result.levels.push(`${a.name} Lv.${a.level}`)
    }
    const rank=[0,3,6,10,16,24,35].reduce((best,level,index)=>a.level>=level && a.wins>=index*(index+2)?index:best,0)
    if(rank>a.rank) {
      a.rank=rank
      a.wage=10+5*rank
      event(state,`${a.name} 승급`)
    }
  })
  if(success) {
    result.reward=t[7]+(party.some(a=>a.traits.includes('탐욕'))?Math.round(t[7]*.06):0)
    result.loot=battle?Math.round(t[7]*(.08+rand(state)*.12)):0
    money(state,`${t[0]} 보상`,result.reward)
    if(result.loot) money(state,'전리품 환산',result.loot)
    state.fame+=t[3]+1
    state.rank=Math.min(6,Math.floor(Math.sqrt(state.fame/16)))
  }
  state.results.push(result)
  event(state,`${t[0]} ${success?'성공':'실패'}${result.deaths.length?' · 사망 '+result.deaths.join(', '):''}`)
}
function recover(state:State,hourly:boolean) {
  for(const a of living(state)) {
    if(a.status==='치료' && state.minute>=a.treatmentEnd) {
      a.injury=0
      a.hp=a.maxHP
      a.mp=a.maxMP
      a.fatigue=Math.max(0,a.fatigue-30)
      a.status='대기'
      event(state,`${a.name} 치료 완료`)
    }
    if(!hourly || (a.status!=='대기' && a.status!=='휴식')) continue
    if(state.policy.heal && treat(state,a)) continue
    if(state.policy.rest && a.status==='대기' && (a.fatigue>=52 || a.hp<a.maxHP*.48)) a.status='휴식'
    const rate=a.status==='휴식'?2:1
    a.hp=Math.min(a.maxHP,a.hp+rate*(a.injury?1:4))
    a.mp=Math.min(a.maxMP,a.mp+rate*3)
    a.fatigue=Math.max(0,a.fatigue-rate*5)
    a.morale=Math.min(85,a.morale+1)
    if(a.status==='휴식' && !a.fatigue && a.hp===a.maxHP && a.mp===a.maxMP) a.status='대기'
  }
}
export function parties(members:Adventurer[],limit=3) {
  const sets:Adventurer[][]=[]
  function visit(start:number,selected:Adventurer[]) {
    if(selected.length) sets.push(selected)
    if(selected.length===limit) return
    for(let i=start;i<members.length;i++) visit(i+1,[...selected,members[i]])
  }
  visit(0,[])
  return sets
}
function automate(state:State) {
  if(!state.policy.dispatch || state.stopped) return
  const candidates=living(state).filter(a=>eligible(a) && a.hp/a.maxHP*100>=state.policy.minHP && a.fatigue<=state.policy.maxFatigue)
  if(!candidates.length) return
  const choices=state.quests.filter(q=>templates[q.template][5]<=3).flatMap(q=>parties(candidates,templates[q.template][4])
    .map(party=>({q,party,chance:estimate(q,party)})).filter(option=>option.chance>=state.policy.minChance))
    .sort((a,b)=>templates[a.q.template][5]-templates[b.q.template][5] || b.chance-a.chance || a.party.length-b.party.length)
  for(const {q,party} of choices) assign(state,q.id,party.map(a=>a.id),'생존 우선')
}
const nextMultiple=(n:number,period:number)=>(Math.floor(n/period)+1)*period
export function advance(state:State,minutes:number) {
  const end=state.minute+Math.max(0,Math.floor(minutes))
  while(state.minute<end) {
    const next=Math.min(end,nextMultiple(state.minute,60),...state.active.map(q=>q.ends),...state.quests.map(q=>q.expires),
      ...state.roster.filter(a=>a.status==='치료').map(a=>a.treatmentEnd))
    state.minute=next
    const completed=state.active.filter(q=>q.ends<=next)
    state.active=state.active.filter(q=>q.ends>next)
    completed.forEach(q=>complete(state,q))
    if(next%60===0 || state.roster.some(a=>a.status==='치료' && a.treatmentEnd<=next)) recover(state,next%60===0)
    if(next%(DAY*3)===0) refreshMarket(state)
    if(next%720===0) generate(state)
    else state.quests=state.quests.filter(q=>q.expires>next)
    if(next%DAY===0) {
      money(state,'모험가 급여',-(upkeep(state)-20))
      money(state,'길드 유지비',-20)
    }
    if(next%60===0 || completed.length) automate(state)
  }
}
export function clock(state:State,now:number,speed:number,offline=false) {
  const elapsed=Math.max(0,now-state.savedAt)
  const applied=offline?(state.policy.offline?Math.min(OFFLINE_CAP,elapsed):0):elapsed
  const rate=offline?1:speed
  const gameMinutes=applied*rate*DAY/DAY_MS+state.remainder
  const minutes=Math.floor(gameMinutes)
  const from=state.minute
  const resultIndex=state.results.length
  const entryIndex=state.ledger.length
  const wasStopped=state.stopped
  state.remainder=gameMinutes-minutes
  state.savedAt=Math.max(state.savedAt,now)
  advance(state,minutes)
  if(offline && elapsed>=60_000) {
    const entries=state.ledger.slice(entryIndex)
    const report={elapsed,applied,minutes,from,to:state.minute,results:state.results.slice(resultIndex),
      income:entries.reduce((sum,e)=>sum+Math.max(0,e.amount),0),expenses:entries.reduce((sum,e)=>sum+Math.max(0,-e.amount),0),
      stopped:!wasStopped && state.stopped}
    state.reports.push(report)
    return report
  }
}
