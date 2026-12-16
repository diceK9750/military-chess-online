import { FORMATION_TEMPLATES, materializeFormation } from '../formation/templates';
import { startGame, applyMove } from '../game/game';
import type { Difficulty } from '../cpu/strategy';
import type { Site } from '../game/types';
import { createSavedMatch, advanceSavedMatch, validateSavedMatch, type SavedCpuMatch } from '../save/match';
import { officers, type Officer } from './command';

export const missions = [
  ['初陣','B4の飛行機を選び、B5を二度押して交戦。最後まで指揮しよう。','guard'],
  ['敵情偵察','作戦帳で敵の動きを追い、終局までに予想を一つ当てよう。','ruse'],
  ['電撃戦','両軍合わせて35手以内に勝利。橋の先へ将官を送ろう。','rush'],
  ['鉄壁の守備','敵が本陣に侵入。2枚差から立て直して勝利しよう。','rush'],
  ['決死の逆転','3枚差、占領戦力も劣勢。残る将官で勝機を探ろう。','rush'],
  ['名将への挑戦','移動履歴を読む智将に勝利。動きで正体を悟らせないように。','sage'],
  ['詰め軍人将棋','次の一手で本陣を占領せよ。別の手でも対局は続きます。','guard'],
] as const;
export interface Mission { index:number; officer:Officer; offset:number }
export interface Sortie { mission:Mission; match:SavedCpuMatch }
export const sortieKey='military-chess:sortie:v1';
const defense='C3:C6 D6:D4 C6:C7 D4:HQ-P1';
const puzzle='D3:D7 D6:D2 D7:HQ-P2 B8:HQ-P2 E4:E8 E5:E3 F3:E3 C5:HQ-P1 E3:E4 HQ-P1:E1 E4:E5 B5:B4 E5:D5 E1:F1 D5:D6 E6:D6 D6:D7 E7:D7';
function opening(index:number) {
  return index===3?defense:index===4?defense+' C2:C3 HQ-P1:B1':index===6?puzzle:'';
}
export function launch(index:number, opponent:Officer, level:Difficulty, seed:number):Sortie {
  const story=missions[index], officer=story?.[2]??opponent;
  const first=materializeFormation(FORMATION_TEMPLATES[index===6?1:0],1);
  const second=materializeFormation(FORMATION_TEMPLATES[officers[officer].formation+(story?0:seed%2)],2);
  let match=createSavedMatch(startGame(first,second,1),story?(index===5?'normal':'easy'):level,story?37:seed);
  for(const step of opening(index).split(' ').filter(Boolean)){
    const [from,to]=step.split(':') as Site[];
    match=advanceSavedMatch(match,applyMove(match.game,{from,to}));
  }
  return {mission:{index,officer,offset:match.game.moveCount},match};
}
export function restore(raw:string):Sortie {
  const {mission,match}=JSON.parse(raw);
  const saved=validateSavedMatch(match);
  const {index,officer,offset}=mission;
  if(!Number.isInteger(index)||index< -1||index>=missions.length||typeof officer!=='string'||!Object.hasOwn(officers,officer))
    throw Error('作戦情報を確認できません');
  const basis=launch(index,officer as Officer,saved.difficulty,saved.cpuSeed);
  if(offset!==basis.mission.offset||officer!==basis.mission.officer||saved.difficulty!==basis.match.difficulty||
    saved.cpuSeed!==basis.match.cpuSeed||JSON.stringify(saved.initialPlacements)!==JSON.stringify(basis.match.initialPlacements)||
    JSON.stringify(saved.game.events.slice(0,offset+1))!==JSON.stringify(basis.match.game.events))
    throw Error('作戦の棋譜が一致しません');
  return {mission,match:saved};
}
export function medal(index:number, won:boolean, plies:number, hits:number) {
  if(index<0)return false;
  if(index===0)return true;
  if(index===1)return hits>0;
  return won && (index!==2||plies<=35) && (index!==6||plies===1);
}
