export const DAY = 1440
export const DAY_MS = 1_800_000
export const OFFLINE_CAP = 72 * 3_600_000
export const speeds = [0,1,2,4,8,16]
export type Status = '대기'|'파견'|'휴식'|'치료'|'사망'
export type Tactic = '공격적'|'균형'|'생존 우선'
export interface Adventurer {
  id:number; name:string; age:number; job:string; rank:number; level:number; xp:number; stats:number[]; traits:string[];
  joined:number; wins:number; losses:number; status:Status; hp:number; maxHP:number; mp:number; maxMP:number;
  fatigue:number; morale:number; injury:number; wage:number; fee:number; treatmentEnd:number;
  death?:{at:number; cause:string}
}
export interface Quest {
  id:number; template:number; expires:number; party:number[]; ends:number; tactic:Tactic;
}
export interface Result {
  at:number; title:string; party:string[]; success:boolean; reward:number; loot:number; logs:string[];
  levels:string[]; injuries:string[]; deaths:string[];
}
export interface Entry { at:number; label:string; amount:number; debt:number }
export interface Report {
  elapsed:number; applied:number; minutes:number; from:number; to:number; results:Result[]; income:number; expenses:number; stopped:boolean;
}
export interface Policy {
  dispatch:boolean; minChance:number; minHP:number; maxFatigue:number; reserve:number;
  rest:boolean; heal:boolean; stopOnDeath:boolean; offline:boolean;
}
export interface State {
  version:1; name:string; minute:number; savedAt:number; remainder:number; rng:number; nextId:number;
  gold:number; debt:number; fame:number; rank:number; roster:Adventurer[]; market:Adventurer[];
  quests:Quest[]; active:Quest[]; results:Result[]; ledger:Entry[]; events:{at:number; text:string}[];
  policy:Policy; stopped:boolean; reports:Report[];
}
export function calendar(minute:number) {
  const d = new Date(Date.UTC(731,0,1) + minute * 60000)
  const time = d.toISOString().slice(11,16)
  return {date:`제국력 ${d.getUTCFullYear()}년 ${d.getUTCMonth()+1}월 ${d.getUTCDate()}일`,time}
}
export function rand(state:{rng:number}) {
  let x = state.rng | 0
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  state.rng = x >>> 0
  return state.rng / 4294967296
}
export const clamp = (value:number,min:number,max:number) => Math.min(max,Math.max(min,value))
