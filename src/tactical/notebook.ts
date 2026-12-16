import { isSite, territory } from '../game/board';
import { PIECES, PIECE_TYPES } from '../game/pieces';
import type { Site, PieceType } from '../game/types';
import type { TacticalView } from '../intelligence/public';
import type { Track } from './tracks';

export const ORDERS = { danger:'危険', watch:'警戒', decoy:'陽動', lure:'囮' };
export type Order = keyof typeof ORDERS;
export const confidence=['低','中','高'] as const;
type Confidence=typeof confidence[number];
export type Note = { confidence?:Confidence; trail?:{ply:number;type:PieceType;level?:Confidence}[]; guess: PieceType | ''; star: boolean; text: string };
export interface Book {
  notes: Partial<Record<Site, Note>>;
  orders: Partial<Record<Site, Order>>;
  visible: boolean;
}
export const emptyBook = (): Book => ({notes:{},orders:{},visible:true});
export const blank: Note = {guess:'',star:false,text:''};
export const notebookKey = (id:string) => 'military-chess:field-notes:v1:'+id;
export const hasNote = (note:Note) => !!(note.star || note.guess || note.text.trim());

/** Excludes all piece IDs, CPU parameters, undisclosed types and ending disclosures.
 * A save reopened earlier in time, or on a different line, must not inherit future notes. */
function signature(view:TacticalView, count:number) {
  const moves = view.history.filter(e=>e.kind==='MOVE').slice(0,count);
  return [view.side,view.ownInitial.map(p=>p.position+p.type).sort().join(','),
    ...moves.map(e=>[e.actor,e.move.from,e.move.to,e.move.lane,e.battle].join('/'))].join('|');
}
function validNote(value:unknown,ply:number): value is Note {
  if (!value || typeof value !== 'object') return false;
  const note=value as Note;
  return (note.guess==='' || PIECE_TYPES.includes(note.guess)) && typeof note.star==='boolean' &&
    (note.confidence===undefined||confidence.includes(note.confidence)) &&
    (note.trail===undefined||(Array.isArray(note.trail)&&note.trail.length<=16&&note.trail.every(v=>
      v&&Number.isSafeInteger(v.ply)&&v.ply>=0&&v.ply<=ply&&PIECE_TYPES.includes(v.type)&&(v.level===undefined||confidence.includes(v.level))))) &&
    typeof note.text==='string' && note.text.length<=80;
}
const invalid = '作戦帳を復元できません。元の記録は保護しています。';
export function loadBook(id:string|undefined,view:TacticalView): {book:Book; warning:string; raw:string|null} {
  const fallback = (warning='') => ({book:emptyBook(),warning,raw:null});
  if (!id) return fallback();
  try {
    const raw=localStorage.getItem(notebookKey(id));
    if (raw===null) return fallback();
    if (raw.length>128000) return fallback(invalid);
    const data=JSON.parse(raw);
    if (data?.version!==1 || !Number.isSafeInteger(data.ply) || data.ply<0 || typeof data.visible!=='boolean' ||
      !data.notes || !data.orders || typeof data.notes!=='object' || typeof data.orders!=='object' ||
      Array.isArray(data.notes) || Array.isArray(data.orders)) return fallback(invalid);
    if (data.ply>view.moveCount || signature(view,data.ply)!==data.line) return fallback('別の局面の作戦帳を保護中。この局面のメモは一時表示です。');
    const book=emptyBook();
    book.visible=data.visible;
    for(const [origin,n] of Object.entries(data.notes)) {
      if (!isSite(origin) || !territory(view.side===1?2:1).includes(origin) || !validNote(n,data.ply)) return fallback(invalid);
      if (hasNote(n)) book.notes[origin]={text:n.text,guess:n.guess,star:n.star,confidence:n.confidence,trail:n.trail?.map(({ply,type,level})=>({ply,type,level}))};
    }
    for(const [site,order] of Object.entries(data.orders)) {
      if (!isSite(site) || typeof order!=='string' || !Object.hasOwn(ORDERS,order)) return fallback(invalid);
      book.orders[site]=order as Order;
    }
    return {book,warning:'',raw};
  } catch { return fallback(invalid); }
}

export function writeBook(id:string,view:TacticalView,book:Book,expected:string|null): string|null {
  const key=notebookKey(id);
  if(localStorage.getItem(key)!==expected) throw new Error('他の画面で変更されています');
  if (!Object.keys(book.notes).length && !Object.keys(book.orders).length && book.visible) {
    localStorage.removeItem(key);
    return null;
  }
  const raw=JSON.stringify({version:1,ply:view.moveCount,line:signature(view,view.moveCount),...book});
  localStorage.setItem(key,raw);
  return raw;
}

export function planAt(book:Book,live:ReadonlyMap<Site,Track>,site:Site) {
  const track=live.get(site),order=book.orders[site],note=track && book.notes[track.origin];
  return [note?.star&&'★重要',note?.guess&&PIECES[note.guess].label+'？',note?.text,order&&ORDERS[order]].filter(Boolean).join(' · ');
}

export type Badge = { site: Site; symbol: '★'|'筆'|'危'|'警'|'誘'|'囮' };
export function badges(book:Book,live:ReadonlyMap<Site,Track>) {
  const marks:Badge[]=[];
  if (!book.visible) return marks;
  for (const [site,t] of live) {
    const n=book.notes[t.origin];
    if(n) marks.push({site,symbol:n.star?'★':'筆'});
  }
  for (const [site,kind] of Object.entries(book.orders)) {
    if (isSite(site) && kind) marks.push({site,symbol:kind==='danger'?'危':kind==='watch'?'警':kind==='lure'?'囮':'誘'});
  }
  return marks;
}
