import { expect, test } from 'vitest';
import { PIECE_TYPES } from '../game/pieces';
import { combat, COMBAT_TYPES } from '../game/combat';
import type { PieceType } from '../game/types';
import { approach, battleClock, duel } from './duel';
import type { BattlefieldPiece } from './state';

const own = (type: PieceType): BattlefieldPiece => ({owner:1,position:'B4',type,unknown:false});
const enemy: BattlefieldPiece = {owner:2,position:'B5',unknown:true};

test('all 16 disclosed identities have a signature, including immobile defenders', () => {
  const accents = PIECE_TYPES.map(type => duel(enemy,own(type),'DEFENDER',false));
  expect(new Set(accents.map(x=>[x.motif,x.rings,x.pitch].join())).size).toBe(16);
  expect(duel(own('engineer'),enemy,'ATTACKER',false).defused).toBe(false);
  expect(duel(own('engineer'),own('mine'),'ATTACKER',false).defused).toBe(true);
  expect(duel(own('engineer'),own('flag'),'ATTACKER',false).defused).toBe(false);
});
test('the display accepts all 225 formal results without resolving a second battle', () => {
  for (const a of COMBAT_TYPES) for (const d of COMBAT_TYPES) {
    const outcome = combat(a,d);
    const cue = duel(own(a),own(d),outcome,false);
    expect(cue.outcome).toBe(outcome);
    expect(cue.defused).toBe(a==='engineer' && d==='mine');
    expect(duel(own(a),enemy,outcome,true).critical).toBe(true);
  }
});
test.each(PIECE_TYPES)('%s cannot influence a masked contact on either side', type => {
  const hidden={...enemy,type};
  for (const result of ['ATTACKER','DEFENDER','MUTUAL'] as const) {
    expect(duel(own('engineer'), hidden,result,false)).toEqual(duel(own('engineer'),enemy,result,false));
    expect(duel(hidden,own('general'),result,false)).toEqual(duel(enemy,own('general'),result,false));
  }
});
test('timing, acceleration and landings stay bounded at both speeds', () => {
  for(const critical of [false,true]) {
    const slow=battleClock(critical,1),fast=battleClock(critical,2);
    expect(slow.contact).toBeLessThan(slow.resolve);
    expect(slow.resolve).toBeLessThan(slow.end);
    expect(fast.end*2).toBe(slow.end);
  }
  for(const type of [...PIECE_TYPES,undefined]) {
    expect(approach(type,0).along).toBe(0);
    expect(approach(type,1).along).toBeCloseTo(1);
    expect(approach(type,1).lift).toBeCloseTo(0);
  }
});
