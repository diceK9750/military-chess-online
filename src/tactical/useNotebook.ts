import { useMemo, useRef, useState } from 'react';
import type { Site } from '../game/types';
import type { TacticalView } from '../intelligence/public';
import { badges, loadBook, planAt, writeBook, type Book } from './notebook';
import { follow } from './tracks';

export function useNotebook(id:string | undefined,view:TacticalView) {
  const [loaded]=useState(()=>loadBook(id,view));
  const raw=useRef(loaded.raw);
  const [book,setBook]=useState(loaded.book);
  const [warning,setWarning]=useState(loaded.warning);
  const [status,setStatus]=useState(loaded.raw?'復元済み':'端末に自動保存');
  const [site,setSite]=useState<Site|null>(null);
  const tracks=useMemo(()=>follow(view),[view]);
  const marks=useMemo(()=>badges(book,tracks.live),[book,tracks]);
  function save(next:Book) {
    setBook(next);
    if (!id || loaded.warning) {setStatus('一時表示');return;}
    try {
      raw.current=writeBook(id,view,next,raw.current);
      setStatus('保存済み');
      setWarning('');
    } catch {
      setStatus('未保存');
      setWarning('メモを保存できません。空き容量・別タブの変更を確認してください。');
    }
  }
  function suggest(focus:Site|null) {
    const recent=[...view.history].reverse().find(e=>e.kind==='MOVE' && e.actor!==view.side);
    const latest=recent?.kind==='MOVE'?recent.move.to:null;
    const preferred=[focus,latest, ...marks.map(m=>m.site),'B5' as const].find(s=>s&&tracks.live.has(s));
    return preferred ?? tracks.live.keys().next().value ?? 'B5';
  }
  const summary=(position:Site)=>book.visible?planAt(book,tracks.live,position):'';
  return {site, setSite, suggest, marks, summary, props:{book,status,warning,save,view,tracks}};
}
