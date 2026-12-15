// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { defaultPlacement } from '../dev/fixtures';
import { applyMove, startGame } from '../game/game';
import { PIECES } from '../game/pieces';
import { tacticalView } from '../intelligence/public';
import { inferEnemies } from '../intelligence/inference';
import { badges, blank, emptyBook, loadBook, notebookKey, planAt, writeBook } from './notebook';
import { changeFor, follow } from './tracks';
import { useNotebook } from './useNotebook';
import FieldJournal from './FieldJournal';
import { MATCH_STORAGE_KEY } from '../save/match';
import { playCpuTurn } from '../cpu/turn';
import type { TacticalView } from '../intelligence/public';
import type { Site } from '../game/types';

const own = defaultPlacement(1), enemy = defaultPlacement(2);
const game = startGame(own,enemy,2);
const view = tacticalView(game,1,own);
const key='a'.repeat(32);
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();});

test('track and inference retain the actual legal candidate after every CPU move and removal',()=>{
  let state=game;
  for(let n=0;n<80&&!state.result;n++) {
    state=playCpuTurn(state,state.turn!,'easy',783+n);
    const v=tacticalView(state,1,own), tracks=follow(v);
    const current=inferEnemies(v);
    expect(tracks.live.size).toBe(current.length);
    for(const t of tracks.all) {
      const original=enemy.find(p=>p.position===t.origin)!;
      const actual=state.pieces.find(p=>p.id===original.id)!;
      expect(t.at).toBe(actual.position);
      if (t.at) {
        const h=current.find(h=>h.position===t.at)!;
        expect(h.candidates).toContain(original.type);
        if(t.actions.at(-1)===n+1) expect(changeFor(v,t,h).before).toBeGreaterThanOrEqual(h.candidates.length);
      }
    }
  }
  expect(state.moveCount).toBeGreaterThan(5);
});
test('one public flight changes candidates, a marker follows while its order stays',()=>{
  const air=enemy.find(p=>p.type==='aircraft')!;
  const move=view.legalMoves.length===0 && tacticalView(game,2,enemy).legalMoves.find(m=>m.from===air.position && m.to.endsWith('4'));
  expect(move).toBeTruthy();
  if (!move) throw Error();
  const v=tacticalView(applyMove(game,move),1,own), current=inferEnemies(v).find(h=>h.position===move.to)!;
  const tracks=follow(v),t=tracks.live.get(move.to)!;
  expect(t.origin).toBe(move.from);
  const delta=changeFor(v,t,current);
  expect(delta.removed).toContain('general');
  expect(delta.now).toBe(1);
  const book=emptyBook();
  book.notes[t.origin]={...blank,guess:'spy',star:true};
  book.orders[t.origin]='danger';
  expect(badges(book,tracks.live)).toEqual([{site:move.to,symbol:'★'},{site:move.from,symbol:'危'}]);
  expect(planAt(book,tracks.live,move.to)).toContain('スパイ？');
  expect(badges({...book,visible:false},tracks.live)).toEqual([]);
});
test('no hidden type, ID, seed or future move can enter the sidecar',()=>{
  const swapped=enemy.map(p=>({...p,id:'secret-'+p.id,type:p.type==='general'?'spy' as const:p.type==='spy'?'general' as const:p.type}));
  const v=tacticalView(startGame(own,swapped,2),1,own);
  const book=emptyBook();book.orders['HQ-P1']='watch';
  const before=writeBook(key,view,book,null);
  const after=writeBook(key,v,book,before);
  expect(after).toBe(before);
  expect(after).not.toMatch(/secret|local-|cpuSeed|initialPlacements/);
  expect(JSON.stringify(follow(v).all)).toBe(JSON.stringify(follow(view).all));
  expect(inferEnemies(v)).toEqual(inferEnemies(view));
  expect(localStorage.getItem(MATCH_STORAGE_KEY)).toBeNull();
  expect(loadBook(key+'2',v).book).toEqual(emptyBook());
  expect(writeBook(key,v,emptyBook(),after)).toBeNull();
});
test('a save from before a memo or a different continuation cannot see or overwrite that memo',()=>{
  const [a,b]=tacticalView(game,2,enemy).legalMoves;
  const first=tacticalView(applyMove(game,a),1,own),second=tacticalView(applyMove(game,b),1,own);
  const data=emptyBook();data.notes.B5={...blank,text:'橋'};
  const raw=writeBook(key,first,data,null);
  for (const other of [view,second]) {
    expect(loadBook(key,other).warning).toContain('別の局面');
    expect(loadBook(key,other).book).toEqual(emptyBook());
    expect(()=>writeBook(key,other,emptyBook(),null)).toThrow();
  }
  expect(localStorage.getItem(notebookKey(key))).toBe(raw);
  expect(loadBook(key,first).book).toEqual(data);
});
test.each(['{','null','[]',JSON.stringify({version:1,ply:0,orders:[],notes:{},visible:true}), 'x'.repeat(128001)])('invalid auxiliary data is inert (%#)',raw=>{
  localStorage.setItem(notebookKey(key),raw);
  const result=loadBook(key,view);
  expect(result.warning).toBeTruthy();expect(result.book).toEqual(emptyBook());
  expect(localStorage.getItem(notebookKey(key))).toBe(raw);
});

function Probe({v=view,ended=false}:{v?:TacticalView;ended?:boolean}) {
  const journal=useNotebook(key,v);
  return <FieldJournal {...journal.props} initial="B5" close={()=>{}} answers={ended?new Map(enemy.map(p=>[p.position as Site,p.type])):undefined}/>;
}
test('separate fact, inference, editable predictions and retrospective, never persisting the answers',()=>{
  const out=render(<Probe/>);
  expect(screen.getByText('公開記録')).toBeVisible();
  expect(screen.getByText(/推理候補/)).toBeVisible();
  fireEvent.click(screen.getByLabelText('重要駒の疑い'));
  fireEvent.click(screen.getByLabelText('大将と予想'));
  fireEvent.change(screen.getByLabelText('推理メモ'),{target:{value:'橋を警戒'}});
  fireEvent.click(screen.getByText('警戒',{selector:'button'}));
  expect(screen.queryByText('実際の駒')).not.toBeInTheDocument();
  out.unmount();
  const again=render(<Probe/>);
  expect(screen.getByLabelText('推理メモ')).toHaveValue('橋を警戒');
  const actual=enemy.find(p=>p.position==='B5')!.type;
  fireEvent.change(screen.getByLabelText('駒種の予想'),{target:{value:actual}});
  const raw=localStorage.getItem(notebookKey(key));
  again.rerender(<Probe ended/>);
  expect(screen.getByText(/1 件中 1 件が一致/)).toBeVisible();
  expect(document.querySelectorAll('[data-origin]')).toHaveLength(23);
  expect(document.querySelector('[data-origin=B5] strong')).toHaveTextContent(PIECES[actual].label);
  expect(localStorage.getItem(notebookKey(key))).toBe(raw);
  again.rerender(<Probe/>);fireEvent.click(screen.getByText('推理を解除'));
  expect(screen.getByLabelText('推理メモ')).toHaveValue('');
  fireEvent.click(screen.getByText('警戒',{selector:'button'}));
  expect(localStorage.getItem(notebookKey(key))).toBeNull();
});
test('storage denial leaves editable session notes and a clear warning',()=>{
  render(<Probe/>);
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error();});
  fireEvent.click(screen.getByLabelText('重要駒の疑い'));
  expect(screen.getByRole('alert')).toHaveTextContent('保存できません');
  expect(screen.getByLabelText('重要駒の疑い')).toHaveAttribute('aria-pressed','true');
});
