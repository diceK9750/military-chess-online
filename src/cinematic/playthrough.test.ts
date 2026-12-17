import { expect, test } from 'vitest';
import { generateCpuPlacement } from '../cpu/placement';
import { chooseCpuMove, type Difficulty } from '../cpu/strategy';
import { observeForCpu } from '../cpu/observation';
import { applyMove, startGame, validateState } from '../game/game';
import { legalMoves } from '../game/movement';
import { tacticalView } from '../intelligence/public';
import { inferEnemies, type PublicProof } from '../intelligence/inference';
import { createSavedMatch, advanceSavedMatch, validateSavedMatch, type SavedCpuMatch } from '../save/match';
import { command, type Officer } from '../strategic/command';
import { launch, missions, restore } from '../strategic/operations';
import { cinematicEvent } from './events';

function playthrough(initial:SavedCpuMatch, humanDifficulty:Difficulty, seed:number, officer?:Officer) {
  let saved=initial, game=saved.game, plies=0, battles=0, special=0, proofs=0, inspections=0;
  const eventIds:Record<string,number>={};
  const begin=performance.now();
  while (!game.result) {
    if(plies>=2300) throw new Error('Match failed to terminate within the rule-based upper bound');
    const side=game.turn!;
    const key=(seed+Math.imul(game.moveCount+1,0x9e3779b9))>>>0;
    const before=game;
    const observation=observeForCpu(before,side);
    expect(observation.pieces.filter(p=>!p.known).every(p=>!('type' in p)&&!('id' in p))).toBe(true);
    const move=side===2&&officer
      ?command(tacticalView(before,2,saved.initialPlacements.p2),officer,saved.difficulty,key)
      :chooseCpuMove(observation,side===1?humanDifficulty:saved.difficulty,key);
    expect(move).not.toBeNull();
    expect(legalMoves(before.pieces,side)).toContainEqual(move);
    const attacker=before.pieces.find(p=>p.position===move!.from)!;
    const defender=before.pieces.find(p=>p.position===move!.to);
    game=applyMove(before,move!);
    validateState(game);
    expect(game.moveCount).toBe(before.moveCount+1);
    expect(game.noncombatCount).toBe(defender?0:before.noncombatCount+1);
    expect(game.events.slice(0,before.events.length)).toEqual(before.events);
    saved=advanceSavedMatch(saved,game);
    plies++; if(defender)battles++;
    // Audit both perspectives, including the truth only in this independent test oracle.
    for(const viewer of [1,2] as const){
      const view=tacticalView(game,viewer,saved.initialPlacements[viewer===1?'p1':'p2']);
      expect(view.pieces.filter(p=>!p.known).every(p=>!('type' in p)&&!('id' in p))).toBe(true);
      let proof:PublicProof={};
      const intel=inferEnemies(view,p=>{proof=p;});
      for(const candidate of intel){
        const actual=game.pieces.find(p=>p.position===candidate.position&&p.owner!==viewer)!;
        expect(candidate.candidates, `seed=${seed} ply=${game.moveCount} viewer=${viewer} site=${candidate.position}`).toContain(actual.type);
        inspections++;
      }
      if(proof.attacker){expect(proof.attacker).toBe(attacker.type);proofs++;}
      if(proof.defender){expect(proof.defender).toBe(defender?.type);proofs++;}
      const event=cinematicEvent(view,game.result);
      if(event){special++;eventIds[event.id]=(eventIds[event.id]??0)+1;
        expect(event.roles.every(t=>t===proof.attacker||t===proof.defender)).toBe(true);}
    }
    if(plies%20===0||game.result)expect(validateSavedMatch(JSON.parse(JSON.stringify(saved))).game).toEqual(game);
  }
  expect(game.turn).toBeNull();
  expect(game.events.at(-1)).toMatchObject({kind:'END',result:game.result});
  console.log('PLAYTHROUGH',JSON.stringify({seed,officer:officer??'standard',difficulty:saved.difficulty,humanDifficulty,plies,battles,special,proofs,inspections,eventIds,result:game.result,ms:Math.round(performance.now()-begin)}));
  return saved;
}
for(const [i,d] of (['easy','normal'] as const).entries())for(const [j,h] of (['easy','normal'] as const).entries())for(const seed of [11,37,9750]){
  test(`full standard match ${d}/${h}/${seed}`,()=>{
    const initial=createSavedMatch(startGame(generateCpuPlacement(1,seed),generateCpuPlacement(2,seed+2026),((i+j+seed)%2+1) as 1|2),d,seed);
    playthrough(initial,h,seed);
  },120_000);
}
for(let index=0;index<missions.length;index++){
  test(`campaign ${index+1}: ${missions[index][0]}`,()=>{
    const sortie=launch(index,missions[index][2],'normal',37);
    const finished=playthrough(sortie.match,'normal',37,sortie.mission.officer);
    expect(restore(JSON.stringify({mission:sortie.mission,match:finished})).match.game).toEqual(finished.game);
  },120_000);
}
