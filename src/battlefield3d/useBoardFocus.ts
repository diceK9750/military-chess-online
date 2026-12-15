import { useEffect, useRef, useState } from 'react';

/** A user gesture may grant native fullscreen. Board focus works independently
 * on iPhone, in embedded browsers, and if a request is denied. */
export function useBoardFocus(available:boolean) {
  const [focus,setFocus]=useState(false);
  const [cameras,setCameras]=useState(false);
  const owned=useRef(false);
  const root=document.documentElement;
  function leave() {
    const requested = owned.current;
    owned.current=false;
    if (requested && document.fullscreenElement===root) {
      void document.exitFullscreen().catch(()=>{});
    }
  }
  useEffect(()=>{
    if (!available) { setFocus(false); setCameras(false); }
  },[available]);
  useEffect(()=>{
    if(!focus) return;
    const changed=()=>{
      if(owned.current&&!document.fullscreenElement) {
        owned.current=false;
        setFocus(false);
      }
    };
    const escape=(event:KeyboardEvent)=>{
      if (event.key==='Escape' && !event.defaultPrevented && !document.querySelector('dialog[open],.compact-picker')) setFocus(false);
    };
    document.addEventListener('fullscreenchange',changed);
    window.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('fullscreenchange',changed);
      window.removeEventListener('keydown',escape);
      leave();
    };
  },[focus]);
  function toggle() {
    if(!available) return;
    setCameras(false);
    setFocus(!focus);
    if (!focus && document.fullscreenEnabled && root.requestFullscreen && !document.fullscreenElement) {
      owned.current=true;
      try {
        void root.requestFullscreen().then(()=>{
          if (!owned.current && document.fullscreenElement===root) void document.exitFullscreen().catch(()=>{});
        }).catch(()=>{owned.current=false;});
      } catch {owned.current=false;}
    }
  }
  return {expanded:available&&focus, toggle, cameras, setCameras};
}
