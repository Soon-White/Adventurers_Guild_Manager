import {describe,expect,it} from 'vitest'
import {advance,assign,clock,dismiss,eligible,hire,newGame,treat,upkeep} from './engine'
import {combat} from './combat'
import {templates} from './content'
import {DAY,DAY_MS,OFFLINE_CAP} from './model'
import {importSave} from './storage'
const fresh=()=>newGame('테스트 길드',0,731)
const select=(s:ReturnType<typeof fresh>,rank=0)=>s.quests.find(q=>templates[q.template][3]===rank)!
describe('길드 운영',()=>{
  it('신규 길드, 초기 모험가와 시장을 생성한다',()=>{
    const s=fresh()
    expect([s.name,s.minute,s.gold,s.fame,s.rank]).toEqual(['테스트 길드',0,3000,0,0])
    expect(s.roster.map(a=>a.job)).toEqual(['검사','마법사','정찰병'])
    expect(s.market).toHaveLength(3)
  })
  it('시간 배속과 정지 및 시계 역행을 처리한다',()=>{
    const s=fresh()
    clock(s,1250,1); clock(s,2500,4); clock(s,3750,0); clock(s,100,16)
    expect(s.minute).toBe(5)
    expect(s.savedAt).toBe(3750)
  })
  it('의뢰 생성, 만료, 3일 시장 갱신을 처리한다',()=>{
    const s=fresh()
    const q=s.quests[0], ids=s.market.map(a=>a.id)
    advance(s,720)
    expect(s.quests.length).toBeGreaterThan(4)
    advance(s,3*DAY-720)
    expect(s.quests.some(x=>x.id===q.id)).toBe(false)
    expect(s.market.map(a=>a.id)).not.toEqual(ids)
  })
  it('동시 파견을 허용하며 중복 참가와 파견 중 해고를 거부한다',()=>{
    const s=fresh()
    const [a,b]=s.roster
    const [q,r]=s.quests
    expect(assign(s,q.id,[a.id,a.id],'균형')).toBe(false)
    expect(assign(s,q.id,[a.id],'균형')).toBe(true)
    expect(assign(s,r.id,[a.id],'균형')).toBe(false)
    expect(dismiss(s,a.id)).toBe(false)
    expect(assign(s,r.id,[b.id],'균형')).toBe(true)
    expect(s.active).toHaveLength(2)
  })
  it('고용과 해고, 일급 및 유지비, 연체와 지출 제한을 처리한다',()=>{
    const s=fresh(), a=s.market[0]
    expect(hire(s,a.id)).toBe(true)
    expect(s.gold).toBe(3000-a.fee)
    expect(dismiss(s,a.id)).toBe(true)
    expect(upkeep(s)).toBe(50)
    advance(s,DAY)
    expect(s.gold).toBe(2950-a.fee)
    s.gold=1
    advance(s,DAY)
    expect([s.gold,s.debt]).toEqual([0,49])
    expect(hire(s,s.market[0].id)).toBe(false)
  })
  it('성공으로 경험치와 레벨을 올리고 치료가 부상을 회복한다',()=>{
    const s=fresh(), a=s.roster[0]
    a.xp=69
    const q=select(s)
    expect(assign(s,q.id,s.roster.map(a=>a.id),'균형')).toBe(true)
    advance(s,templates[q.template][6])
    expect(s.results[0].success).toBe(true)
    expect(a.level).toBe(2)
    a.injury=2
    a.hp=1
    expect(treat(s,a)).toBe(true)
    advance(s,240)
    expect([a.status,a.injury,a.hp]).toEqual(['대기',0,a.maxHP])
  })
  it('시드가 같으면 전투, 스킬 및 결과가 재현된다',()=>{
    const s=fresh()
    const a=combat(s.roster,[0,0],'균형',{rng:731})
    expect(a.success).toBe(true)
    expect(a.logs.some(line=>/강타|회전 베기|화염탄|서리 폭풍|급소 사격|연발 사격/.test(line))).toBe(true)
    expect(combat(s.roster,[0,0],'균형',{rng:731})).toEqual(a)
    const doomed={...s.roster[0],hp:1,mp:0}
    expect(combat([doomed],[7,7,7],'공격적',{rng:731}).success).toBe(false)
  })
  it('위험 의뢰에서 영구 사망할 수 있으며 자동 파견을 중단한다',()=>{
    const checks=Array.from({length:50},(_,i)=>{
      const s=newGame('추모',0,i+1)
      const q=s.quests[0], a=s.roster[0]
      q.template=2
      a.hp=5
      expect(assign(s,q.id,[a.id],'공격적')).toBe(true)
      s.policy.dispatch=true
      s.policy.minHP=100
      s.roster.slice(1).forEach(a=>{a.injury=2})
      advance(s,720)
      return {s,a}
    })
    const death=checks.find(({a})=>a.status==='사망')!
    expect(death).toBeDefined()
    expect(death.a.death?.cause).toContain('검은 골짜기 토벌')
    expect(death.s.stopped).toBe(true)
    expect(death.s.policy.dispatch).toBe(false)
    expect(eligible(death.a)).toBe(false)
    expect(assign(death.s,death.s.quests[0].id,[death.a.id],'균형')).toBe(false)
    expect(checks.some(({a})=>a.status!=='사망' && a.injury>0)).toBe(true)
  })
  it('자동 파견은 활성화 후 낮은 위험을 우선한다',()=>{
    const s=fresh()
    advance(s,60)
    expect(s.active).toHaveLength(0)
    s.policy.dispatch=true
    advance(s,60)
    expect(s.active.length).toBeGreaterThan(0)
    expect(templates[s.active[0].template][5]).toBe(1)
  })
  it('미접속 진행을 1배속으로 제한하고 복원 시 중복 보상을 막는다',()=>{
    const s=fresh()
    assign(s,s.quests[0].id,s.roster.map(a=>a.id),'균형')
    const now=OFFLINE_CAP+DAY_MS
    const report=clock(s,now,16,true)!
    expect(report.applied).toBe(OFFLINE_CAP)
    expect(report.minutes).toBe(144*DAY)
    expect(report.results).toHaveLength(1)
    const restored=importSave(JSON.stringify(s))
    expect(restored).toEqual(s)
    expect(clock(restored,now,16,true)).toBeUndefined()
    expect(restored).toEqual(s)
  })
  it('미접속을 끄면 시간과 장부가 진행되지 않는다',()=>{
    const s=fresh();s.policy.offline=false
    expect(clock(s,DAY_MS,0,true)?.minutes).toBe(0)
    expect(s.ledger).toHaveLength(1)
  })
  it('손상된 백업과 진행 중 의뢰가 누락된 백업을 거부한다',()=>{
    expect(()=>importSave('{')).toThrow()
    expect(()=>importSave('{"version":1}')).toThrow()
    const s=fresh();s.roster[0].status='파견'
    expect(()=>importSave(JSON.stringify(s))).toThrow()
  })
})
