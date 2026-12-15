import { useEffect, useState } from 'react';
import type { PieceType } from '../game/types';
import { spriteFrame, spriteUrl, spriteSheet, SPRITE_COLUMNS, IDLE_TICK_MS } from '../battlefield3d/sprites';
import { SPRITE_SHEETS } from '../battlefield3d/spriteSheets';

export function Portrait({type, animate = false}: { type: PieceType; animate?: boolean }) {
  const sheet = spriteSheet({type, owner:1, unknown:false, position:'B3'});
  const rows = SPRITE_SHEETS[sheet].rows;
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    const start = performance.now();
    function sync() {
      window.clearInterval(timer);
      setFrame(0);
      if (motion?.matches || document.hidden) return;
      timer = window.setInterval(() => setFrame(spriteFrame(sheet,performance.now()-start)), IDLE_TICK_MS);
    }
    sync();
    motion?.addEventListener?.('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(timer);
      motion?.removeEventListener?.('change', sync);
      document.removeEventListener('visibilitychange',sync);
    };
  }, [sheet,animate]);
  const col = frame%SPRITE_COLUMNS, row = Math.floor(frame/SPRITE_COLUMNS);
  return <span aria-hidden="true" className="field-portrait" style={{backgroundImage:`url("${spriteUrl(sheet)}")`,
    backgroundSize:`${100*SPRITE_COLUMNS}% ${rows*100}%`,backgroundPosition:`${100*col/(SPRITE_COLUMNS-1)}% ${100*row/(rows-1)}%`}}/>;
}
