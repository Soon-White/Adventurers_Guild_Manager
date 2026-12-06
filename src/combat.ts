import {enemies,jobs} from './content'
import {clamp,rand,type Adventurer,type Tactic} from './model'

interface Fighter {
  name:string; hp:number; max:number; mp:number; power:number; speed:number; armor:number;
  guard:boolean; fled:boolean; hitsAfterDown:number; member?:Adventurer
}
const available = (f:Fighter) => f.hp > 0 && !f.fled

export function combat(party:Adventurer[], foes:number[], tactic:Tactic, seed:{rng:number}) {
  const logs:string[] = []
  const allies:Fighter[] = party.map(a => ({
    name:a.name, member:a, hp:a.hp,max:a.maxHP,mp:a.mp,
    power:Math.max(a.stats[0],a.stats[3],a.job==='사제'?a.stats[4]*.75:0) *
      (1-a.fatigue/170) * (.8+a.morale/250) * (a.traits.includes('용감함')?1.12:1),
    speed:a.stats[1],armor:a.stats[2]/5,guard:false,fled:false,hitsAfterDown:0,
  }))
  const monsters:Fighter[] = foes.map((id,index) => {
    const e = enemies[id]
    return {name:`${e.name} ${index+1}`,hp:e.hp,max:e.hp,mp:0,power:e.power,speed:e.speed,armor:1,guard:false,fled:false,hitsAfterDown:0}
  })
  for(let round=1;round<=18 && allies.some(available) && monsters.some(available);round++) {
    logs.push(`${round} 라운드`)
    const order = [...allies,...monsters].filter(available)
      .map(f=>({f,initiative:f.speed+rand(seed)*5})).sort((a,b)=>b.initiative-a.initiative)
    for(const {f} of order) {
      if(!available(f)) continue
      f.guard = false
      const friends = f.member ? allies : monsters
      const opponents = f.member ? monsters : allies
      const targets = opponents.filter(available)
      if(!targets.length) break
      const retreat = tactic==='생존 우선'?.31:tactic==='균형'?.16:.07
      const coward = f.member?.traits.includes('겁쟁이') ? .14 : 0
      if(f.member && f.hp/f.max < retreat+coward) {
        f.fled=true
        logs.push(`${f.name} 후퇴`)
        continue
      }
      const wounded = friends.filter(available).sort((a,b)=>a.hp/a.max-b.hp/b.max)[0]
      const skills = f.member ? jobs[f.member.job].skills.filter(s=>s[1]<=f.mp) : []
      const skill = skills.find(s=>s[3]==='heal' && wounded.hp/wounded.max<.68) ??
        skills.find(s=>s[3]==='guard' && tactic!=='공격적' && wounded.hp/wounded.max<.52 && rand(seed)<.42) ??
        skills.find(s=>s[3]==='all' && targets.length>1 && rand(seed)<.55) ??
        skills.find(s=>s[3]==='hit' && rand(seed)<.8)
      if(skill) f.mp-=skill[1]
      if(skill?.[3]==='heal') {
        const amount=Math.min(wounded.max-wounded.hp,Math.round(f.power*skill[2]))
        wounded.hp+=amount
        logs.push(`${f.name} · ${skill[0]} → ${wounded.name} HP +${amount}`)
        continue
      }
      if(skill?.[3]==='guard') {
        wounded.guard=true
        logs.push(`${f.name} · ${skill[0]} → ${wounded.name} 보호`)
        continue
      }
      if(!f.member && allies.some(a=>a.hp===0) && rand(seed)<.12) {
        const down=allies.find(a=>a.hp===0)!
        down.hitsAfterDown++
        logs.push(`${down.name} 전투 불능 중 추가 피해`)
        continue
      }
      for(const target of skill?.[3]==='all'?targets:[targets[Math.floor(rand(seed)*targets.length)]]) {
        const attack=skill?.[0]??'일반 공격'
        const luck=f.member?.traits.includes('행운아')?.045:f.member?.traits.includes('불운')?-.045:0
        if(rand(seed)>clamp(.87+(f.speed-target.speed)*.013+luck,.55,.97)) {
          logs.push(`${f.name} · ${attack} → ${target.name} 회피`)
          continue
        }
        const stance=f.member?(tactic==='공격적'?1.15:tactic==='생존 우선'?.91:1):1
        const damage=Math.max(1,Math.round((f.power*(skill?.[2]??1)*stance*(.8+rand(seed)*.4)-target.armor)*(target.guard?.45:1)))
        target.hp=Math.max(0,target.hp-damage)
        logs.push(`${f.name} · ${attack} → ${target.name} 피해 ${damage} · HP ${target.hp}/${target.max}${target.hp===0?' · 전투 불능':''}`)
      }
    }
  }
  const success=monsters.every(f=>f.hp===0)
  logs.push(success?'승리':'패배 또는 철수')
  return {success,allies,logs}
}
