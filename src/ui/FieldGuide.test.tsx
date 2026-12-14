// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, test, expect, vi } from 'vitest';
import { PIECES, PIECE_TYPES } from '../game/pieces';
import { legalMoves } from '../game/movement';
import { FieldGuide } from './FieldGuide';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

test('every public portrait and its diagram are independent of an active match',()=>{
  const {container}=render(<FieldGuide back={()=>{}}/>);
  const images=new Set<string>();
  for(const type of PIECE_TYPES){
    fireEvent.click(screen.getByRole('button',{name:PIECES[type].label}));
    const expected=legalMoves([{type,position:'B3',owner:1,id:'demo'}],1).map(move=>move.to);
    expect(screen.getByRole('img')).toHaveAccessibleName(expected.length?'B3からの移動先 '+expected.join('、'):'移動不可');
    expect(container.querySelectorAll('.reachable')).toHaveLength(expected.length);
    expect(container.querySelectorAll('.movement-map span')).toHaveLength(46);
    images.add(container.querySelector<HTMLElement>('.field-portrait')!.style.backgroundImage);
  }
  expect(images.size).toBe(16);
  expect([...images].every(url=>url.includes('.webp')&&!url.includes('unknown'))).toBe(true);
  expect(screen.getByText(/支えがなければ敗北/)).toBeVisible();
});
test('motion preference replaces playback with a static portrait and leaves navigation usable',()=>{
  vi.stubGlobal('matchMedia',()=>({matches:true}));
  const back=vi.fn();
  render(<FieldGuide back={back}/>);
  expect(screen.getByText('動きを減らす設定で静止中')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'タイトルへ戻る'}));
  expect(back).toHaveBeenCalledOnce();
});
