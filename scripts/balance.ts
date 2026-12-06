import {templates} from '../src/content'
import {advance,assign,availableFunds,eligible,estimate,healCost,hire,newGame,parties,treat} from '../src/engine'
import {DAY,type State,type Tactic} from '../src/model'

const modes=['저위험','균형','고위험','자동 파견','유지비만'] as const
const seeds=[731,1701,10819,29143,96517]
function simulate(mode:typeof modes[number],days:number,seed:number) {
  const s=newGame('시뮬레이션',0,seed)
  s.policy.heal=mode!=='유지비만'
  s.policy.dispatch=mode==='자동 파견'
  let firstHire=0
  let debt=false
  let survivors=s.roster.length
  for(let hour=0;hour<days*24;hour++) {
    if(mode!=='유지비만') {
      const living=s.roster.filter(a=>!a.death).length
      if(s.gold>=3200 && living<5 && hour>=24) {
        const candidate=s.market.find(a=>a.fee<=availableFunds(s))
        if(candidate && hire(s,candidate.id)) firstHire||=Math.floor(hour/24)+1
      }
      if(mode!=='자동 파견') dispatch(s,mode)
    }
    advance(s,60)
    debt ||= s.debt>0
    survivors=s.roster.filter(a=>!a.death).length
  }
  const attempts=s.results.reduce((n,r)=>n+r.party.length,0)
  const injuries=s.results.reduce((n,r)=>n+r.injuries.length,0)
  const deaths=s.roster.length-survivors
  return {gold:s.gold,completed:s.results.length,wins:s.results.filter(r=>r.success).length,
    levelUps:s.results.reduce((n,r)=>n+r.levels.length,0),attempts,injuries,deaths,firstHire,debt:debt?1:0,
    sustainable:s.gold>0 && !s.debt && survivors>0?1:0}
}
function dispatch(s:State,mode:'저위험'|'균형'|'고위험') {
  const tactic:Tactic=mode==='저위험'?'생존 우선':mode==='균형'?'균형':'공격적'
  for(const a of s.roster) if(a.injury && availableFunds(s)>=healCost(a)) treat(s,a)
  const quests=s.quests.filter(q=>{
    const risk=templates[q.template][5]
    return mode==='저위험'?risk===1:mode==='균형'?risk<=3:risk>=4
  }).sort((a,b)=>templates[b.template][5]-templates[a.template][5])
  for(const q of quests) {
    const recommended=templates[q.template][4]
    const teams=parties(s.roster.filter(a=>eligible(a)&&a.fatigue<62 && a.hp/a.maxHP>=.61),recommended)
      .filter(p=>p.length===recommended)
      .sort((a,b)=>estimate(q,b)-estimate(q,a))
    if(teams.length && (mode==='고위험'||estimate(q,teams[0])>=75)) assign(s,q.id,teams[0].map(a=>a.id),tactic)
  }
}
console.log('시드',seeds.join(', '))
for(const days of [30,90]) {
  console.log(`\n${days}일 | 운영 · 평균 자금 · 평균 완료 · 성공률 · 평균 레벨 상승 · 부상률 · 사망률 · 평균 첫 고용일 · 연체 시드 · 지속 시드`)
  for(const mode of modes) {
    const runs=seeds.map(seed=>simulate(mode,days,seed))
    const sum=(key:keyof typeof runs[number])=>runs.reduce((n,r)=>n+r[key],0)
    const hired=runs.filter(r=>r.firstHire)
    const percent=(n:number,d:number)=>d?`${(100*n/d).toFixed(1)}%`:'—'
    console.log([mode,Math.round(sum('gold')/runs.length),(sum('completed')/runs.length).toFixed(1),percent(sum('wins'),sum('completed')),
      (sum('levelUps')/runs.length).toFixed(1),percent(sum('injuries'),sum('attempts')),percent(sum('deaths'),sum('attempts')),
      hired.length?(sum('firstHire')/hired.length).toFixed(1):'—',sum('debt'),sum('sustainable')].join(' | '))
  }
}
