// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { applyMove, startGame } from '../game/game';
import { PIECES } from '../game/pieces';
import type { Site } from '../game/types';
import { tacticalView } from '../intelligence/public';
import { advanceSavedMatch, validateSavedMatch, MATCH_STORAGE_KEY } from '../save/match';
import { blank, emptyBook, loadBook, writeBook } from '../tactical/notebook';
import { command, officers, type Officer } from './command';
import { launch, missions, restore } from './operations';
import { study, record, briefing } from './analysis';
import { scorePhase } from './march';

afterEach(()=>localStorage.clear());
// Only the player's moves. Every reply is chosen afresh by the shipped officer.
const lines=[
  'B4:B5 C3:HQ-P2 C2:C3 E3:E4 E4:E5 B3:B5 A3:B3 B3:B4 F3:E3 B4:B3 E1:E2 B3:B4 E2:E3 E3:E4 E4:E5 E5:D5 D5:D6 D6:D7 D7:HQ-P2 D3:E3 B4:B3 B3:B4 D4:E4 F4:F3 B4:B3 B3:B4 A2:A3 B5:B6 B4:B5 B5:B6 B6:C6 C6:C7 C7:HQ-P2',
  'C3:C6 B4:B5 E1:E2 E2:D2 C2:C3 B5:C5 A4:B4 A3:A4 C5:HQ-P2 F2:E2 E4:E5 E3:E4 F3:E3 E4:E5 E5:E6 E6:D6 E3:E4 B4:B5 A4:B4 E4:E5 E5:E6 E6:E7 E7:E8 E8:HQ-P2 B4:A4 A4:B4 B5:A5 B4:B5 B5:B6 B6:C6 C6:C7 C7:HQ-P2',
  'B4:B6 B6:B7 B7:B8 C3:HQ-P1 C2:C3 E3:E4 F3:E3 E3:D3 B8:B5 E1:E2 E2:E3 E3:E4 E4:E5 E5:E6 E6:E7 B5:C5 E7:D7 D7:HQ-P2',
  'C2:C3 E3:D3 F3:E3 B4:B6 B6:B7 E3:E4 E4:E5 B7:B2 E1:E2 E2:E3 E3:D3 D3:D4 D4:E4 E4:E5 E5:E6 E6:E7 E7:D7 D7:HQ-P2',
  'B4:B1 B3:B5 A3:B3 E3:E4 B3:B4 E1:E2 E2:E3 E3:E4 E4:E5 E5:D5 D5:D6 F3:E3 D6:D7 D7:HQ-P2',
  'C3:HQ-P2 B4:B7 C2:C3 B7:B5 B5:B6 B6:A6 E3:E4 A6:A8 F3:E3 E4:D4 E3:E4 E4:E5 C3:C4 B3:B5 A3:B3 B3:B4 B5:B7 B4:B5 B5:C5 C5:C6 C6:C7 C7:HQ-P2',
  'D7:HQ-P2',
];
test.each(missions.map((m,i)=>[i,m[0]] as const))('mission %i %s has a playable solution',(index)=>{
  const sortie=launch(index,'sage','easy',99);
  let {match}=sortie;
  const {mission}=sortie;
  expect(restore(JSON.stringify(sortie))).toEqual(sortie);
  expect(study(match.game,match.initialPlacements,emptyBook(),'demo',mission)).toBeNull();
  const material=match.game.pieces.filter(p=>p.position);
  const balance=(capturers=false)=>material.filter(p=>!capturers||PIECES[p.type].captures).reduce((n,p)=>n+(p.owner===1?1:-1),0);
  if(index===3){expect(balance()).toBe(-2);expect(material.find(p=>p.position==='HQ-P1')?.owner).toBe(2);}
  if(index===4){expect(balance()).toBe(-3);expect(balance(true)).toBe(-1);}
  const book=emptyBook();
  for(const token of lines[index].split(' ')){
    const [from,to]=token.split(':') as Site[];
    expect(match.game.turn).toBe(1);
    match=advanceSavedMatch(match,applyMove(match.game,{from,to}));
    if(match.game.turn===2){
      const view=tacticalView(match.game,2,match.initialPlacements.p2);
      const move=command(view,mission.officer,match.difficulty,(match.cpuSeed+Math.imul(match.game.moveCount+1,0x9e3779b9))>>>0);
      expect(view.legalMoves).toContainEqual(move);
      match=advanceSavedMatch(match,applyMove(match.game,move));
      if(index===1&&match.game.moveCount===2){
        expect(move).toEqual({from:'E5',to:'E2'});
        book.notes.E5={...blank,guess:'aircraft',confidence:'高'};
      }
    }
  }
  expect(validateSavedMatch(match).game.result).toEqual({winner:1,reason:'HQ_CAPTURE'});
  const review=study(match.game,match.initialPlacements,book,match.localGameId,mission)!;
  expect(review.summary.badge).toBe(true);
  expect(review.picks.at(-1)?.ply).toBe(match.game.moveCount);
  expect(review.stats.reduce((sum,s)=>sum+s.win+s.tie+s.loss,0)).toBe(review.turns);
  expect(record(review.summary)).toHaveLength(1);
  expect(record(review.summary)).toHaveLength(1);
  expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
});
test.each(Object.keys(officers) as Officer[])('%s is invariant under hidden rank and ID permutations',officer=>{
  const {match}=launch(-1,officer,'normal',12);
  const {p1,p2}=match.initialPlacements;
  const alt=p1.map(p=>({...p,id:'hidden-'+p.id,type:p.type==='general'?'spy' as const:p.type==='spy'?'general' as const:p.type}));
  const observations=[p1,alt].map(army=>{
    const v=tacticalView(startGame(army,p2,2),2,p2);
    expect(JSON.stringify(v)).not.toContain('hidden-');
    expect(v.pieces.filter(p=>!p.known).every(p=>!('type' in p)&&!('id' in p))).toBe(true);
    return [v,briefing(v),scorePhase(v),...Array.from({length:12},(_,seed)=>command(v,officer,'normal',seed))];
  });
  expect(observations[0]).toEqual(observations[1]);
});
test('confidence, earlier guesses and decoys survive independently of the match',()=>{
  const s=launch(3,'guard','easy',15);
  const view=tacticalView(s.match.game,1,s.match.initialPlacements.p1);
  const book=emptyBook();
  book.notes.E6={...blank,guess:'major',confidence:'低',trail:[{ply:2,type:'general'},{ply:4,type:'major',level:'低'}]};
  book.orders.B5='lure';
  writeBook('test',view,book,null);
  expect(loadBook('test',view).book).toEqual(book);
  expect(()=>restore(JSON.stringify({...s,mission:{...s.mission,index:5}}))).toThrow();
  expect(scorePhase(view)).toBe(2);
});
