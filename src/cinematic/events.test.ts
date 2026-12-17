import { describe, expect, test } from 'vitest';
import { cinematicEvent, portraitStyle } from './events';
import type { TacticalView } from '../intelligence/public';
import type { PieceType } from '../game/types';
import { PIECE_TYPES } from '../game/pieces';
const initial:TacticalView['ownInitial']=Array.from({length:23},(_,i)=>({type:i===0?'general':'captain',position:(i===0?'B4':i===19?'B3':`${'ABCDEF'[i%6]}${1+Math.floor(i/6)}`) as TacticalView['ownInitial'][number]['position']}));
describe('cinematic public proof',()=>{
  test('a spy that moves and defeats the known general is proven',()=>{
    // B5 to B4 is a legal boundary crossing. Public victim is the viewer's general.
    const v:TacticalView={side:1,turn:1,moveCount:1,noncombatCount:0,legalMoves:[],ownInitial:initial,
      pieces:[{owner:2,position:'B4',known:false}],
      history:[{kind:'MOVE',actor:2,moveNumber:1,move:{from:'B5',to:'B4'},battle:'ATTACKER'}]};
    expect(cinematicEvent(v,null)).toMatchObject({id:'E01',roles:['spy','general']});
    expect(cinematicEvent({...v,ownInitial:[]},null)?.roles??[]).toEqual([]);
  });
  test('ambiguous ordinary movement never exposes a type',()=>{
    const v:TacticalView={side:1,turn:1,moveCount:1,noncombatCount:1,legalMoves:[],ownInitial:initial,
      pieces:[{owner:2,position:'B4',known:false}],history:[{kind:'MOVE',actor:2,moveNumber:1,move:{from:'B5',to:'B4'},battle:null}]};
    expect(cinematicEvent(v,null)).toMatchObject({id:'E11',roles:[]});
  });
  test('overflight is inferred from public occupancy, not enemy identity',()=>{
    const v:TacticalView={side:1,turn:1,moveCount:1,noncombatCount:1,legalMoves:[],ownInitial:initial,
      pieces:[{owner:2,position:'A4',known:false},{owner:2,position:'A5',known:false}],history:[{kind:'MOVE',actor:2,moveNumber:1,move:{from:'A6',to:'A4'},battle:null}]};
    expect(cinematicEvent(v,null)).toMatchObject({id:'E03',roles:['aircraft']});
  });
  test('all sixteen types have distinct public catalogue cells',()=>expect(new Set(PIECE_TYPES.map(t=>portraitStyle(t as PieceType).backgroundPosition)).size).toBe(16));
});
