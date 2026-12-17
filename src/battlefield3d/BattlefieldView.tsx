import { stopEffects } from '../cinematic/effects';
import { readPiecePresentation, stageArt, type PiecePresentation } from '../cinematic/stage';
import { playVoice, stopVoice } from '../cinematic/voice';
import { THEMES, readTheme, portraitStyle, pieceLabel, type EpicEvent, type FieldTheme } from '../cinematic/events';
import { playEpic } from '../ui/sound';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBoardFocus } from './useBoardFocus';
import { readPace, PACE_KEY, type Duel, type Pace } from './duel';
import { PIECES } from '../game/pieces';
import type { BattlefieldHandlers, BattlefieldViewState, CameraPreset } from './state';
import type { BattlefieldRenderer } from './renderer';
import { VictoryCelebration } from './VictoryCelebration';
import { autoQuality, readVisualSettings, VISUAL_SETTINGS_KEY, type QualityChoice } from './settings';
import { approachingEnemies } from './assistance';
import {BattlefieldOverview} from './BattlefieldOverview';
import {PieceLegend} from './PieceLegend';
import {CompactPiecePicker} from './CompactPiecePicker';
import {useMobileScreen} from './viewport';
import {RuleReference} from '../ui/RuleReference';
import { SPRITE_SHEETS, type SpriteSheetKey } from './spriteSheets';
import { spriteUrl } from './sprites';
import {DEFAULT_PLAY_CAMERA} from './state';

export function BattlefieldView({ epic, notebook, bookTrigger, state, onSiteSelect, onLaneSelect, onDragStart, onPieceDrop, onAnimationChange, onReplayComplete, onUnavailable, endgame, commands, primaryControls, caption,primaryCommands,secondaryContent,compactMode=true,stageOverlay,stageHeading,playback }: { epic?:EpicEvent|null; notebook?:ReactNode; bookTrigger?:ReactNode; stageOverlay?:ReactNode; stageHeading?:ReactNode; playback?:ReactNode; compactMode?:boolean; state: BattlefieldViewState; commands?: ReactNode; primaryControls?:ReactNode; caption?: ReactNode; primaryCommands?:(open:()=>void)=>ReactNode; secondaryContent?:ReactNode; onUnavailable?(): void; endgame?: { honor?:string; rematch?:boolean; fresh?: boolean; label: string; reason: string; onNew?(): void; onReplay?(): void; onSave?(): void } } & BattlefieldHandlers) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<BattlefieldRenderer | null>(null);
  const resultPanel = useRef<HTMLDivElement>(null);
  const [pace, setPace] = useState(readPace);
  const [theme,setTheme]=useState(readTheme);
  const [piecePresentation,setPiecePresentation]=useState(readPiecePresentation);
  const [special,setSpecial]=useState<EpicEvent|null>(null);
  const lastEpicMove=useRef(state.moveCount);
  useEffect(()=>{
    // Dependency changes cancel the prior timer; also dismiss its overlay.
    setSpecial(null);
    if(state.moveCount===lastEpicMove.current)return;
    lastEpicMove.current=state.moveCount;
    if(!epic||pace===0||state.phase||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    setSpecial(epic);playEpic(epic.id);if(pace===2)playVoice(epic.id);
    const timer=setTimeout(()=>setSpecial(null),pace===2?2600:1300);
    return()=>{clearTimeout(timer);stopVoice();};
  },[state.moveCount,epic,pace,state.phase]);
  const skipAll=()=>{stopEffects();stopVoice();setSpecial(null);renderer.current?.skip?.();};
  const [struck, setStruck] = useState(false);
  const [contact, setContact] = useState<Duel | null>(null);
  const [settings, setSettings] = useState(readVisualSettings);
  const mobile=useMobileScreen();
  const [automatic] = useState(() => autoQuality({width:window.innerWidth,dpr:window.devicePixelRatio||1,memory:(navigator as Navigator & {deviceMemory?:number}).deviceMemory}));
  const [settingError,setSettingError] = useState('');
  const quality = settings.quality === 'auto' ? automatic : settings.quality;
  const renderState = useMemo(() => ({...state, quality, battlePace:pace===0?0 as const:1 as const, theme, piecePresentation, overlay:settings.overlay, freshVictory:!!endgame?.fresh && state.result?.winner===state.viewer}), [state,quality,settings.overlay,endgame?.fresh,pace,theme,piecePresentation]);
  const current = useRef({ state:renderState, onSiteSelect, onLaneSelect, onDragStart, onPieceDrop, onAnimationChange,onReplayComplete,onUnavailable });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const homeCamera: CameraPreset = state.phase === 'replay' ? 'full' : DEFAULT_PLAY_CAMERA;
  const [camera, setCamera] = useState<CameraPreset>(homeCamera);
  const [busy, setBusy] = useState(false);
  const compact=mobile&&compactMode&&status!=='error';
  const {expanded,toggle,cameras:showCameras,setCameras}=useBoardFocus(compact && state.phase!=='replay' && !state.finished);
  const [detailsOpen,setDetailsOpen]=useState(false),moreButton=useRef<HTMLButtonElement>(null);
  const [captureBusy,setCaptureBusy]=useState(false),[captureNotice,setCaptureNotice]=useState('');
  async function saveScene(share=false){
    if(captureBusy||!renderer.current?.capture)return;setCaptureBusy(true);setCaptureNotice('');
    try{const snapshot=current.current.state;const image=await renderer.current.capture();const {captureScene}=await import('./capture');setCaptureNotice(await captureScene(image,snapshot,snapshot.cinematic?.title??(endgame?`${endgame.label} · ${endgame.reason}`:'軍議盤'),share));}
    catch{setCaptureNotice('画像を保存できません。対局と保存データは変更していません。');}
    finally{setCaptureBusy(false);}
  }
  current.current = { state:renderState, onSiteSelect, onLaneSelect, onDragStart, onPieceDrop, onAnimationChange,onReplayComplete,onUnavailable };
  useEffect(() => { try { localStorage.setItem(VISUAL_SETTINGS_KEY,JSON.stringify(settings)); setSettingError(''); } catch { setSettingError('表示設定を保存できません。対局は続けられます。'); } },[settings]);
  useEffect(() => {
    let cancelled = false;
    let restarting = false;
    const fail = () => {
      const retryGL = renderer.current?.backend === 'webgpu' && !restarting;
      renderer.current?.dispose(); renderer.current = null;
      if (!cancelled) { setContact(null); setBusy(false); current.current.onAnimationChange?.(false); }
      if (!cancelled && retryGL) { restarting = true; setStatus('loading'); void load(true); return; }
      if (!cancelled) { setStatus('error'); current.current.onUnavailable?.(); }
    };
    async function load(forceWebGL = false) {
      try {
      const { createBattlefield } = current.current.state.phase==='replay' ? await import('./cinematicRenderer') : await import('./renderer');
      if (cancelled) return;
      const startingState = current.current.state;
      const created = await createBattlefield(host.current!, startingState, fail, {
        onSiteSelect: site => current.current.onSiteSelect(site),
        onLaneSelect: lane => current.current.onLaneSelect(lane),
        onReplayComplete:moveCount=>current.current.onReplayComplete?.(moveCount),
        onCameraChange:preset=>setCamera(preset),
        onDragStart: site => current.current.onDragStart?.(site),
        onPieceDrop: (from, to, lane) => current.current.onPieceDrop?.(from, to, lane),
        onContact: () => { if (!cancelled) setStruck(true); },
        onDuelChange: cue => { if (!cancelled) { setStruck(false); setContact(cue); } },
        onAnimationChange: active => { setBusy(active); current.current.onAnimationChange?.(active); },
      }, forceWebGL, catalogue);
      if (cancelled) { created.dispose(); return; }
      renderer.current = created;
      created.update(current.current.state);
      setStatus('ready');
      } catch { fail(); }
    }
    // Board artwork decodes in parallel with Three and device setup. The public
    // catalogue never depends on a hidden deployment. The replay reuses HTTP cache.
    const catalogue = new Map<SpriteSheetKey, HTMLImageElement>();
    void load();
    if (current.current.state.phase !== 'replay') {
      for (const sheet of Object.keys(SPRITE_SHEETS) as SpriteSheetKey[]) {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = spriteUrl(sheet);
        catalogue.set(sheet, image);
        void image.decode?.().catch(() => { /* The renderer owns the model fallback. */ });
      }
    }
    return () => { catalogue.clear(); cancelled = true; renderer.current?.dispose(); renderer.current = null; };
  }, []);
  // Apply the next position and its input lock before the browser can paint
  // a human turn between the CPU committing its reply and starting its motion.
  useLayoutEffect(() => {
    try { renderer.current?.update(renderState); }
    catch { renderer.current?.dispose(); renderer.current = null; setContact(null); setBusy(false); setStatus('error'); current.current.onAnimationChange?.(false); current.current.onUnavailable?.(); }
  }, [renderState]);
  const interaction = state.interaction;
  const setup = state.phase === 'setup';
  const replay = state.phase === 'replay';
  const outcome = state.result?.winner === null ? 'draw' : state.result?.winner === state.viewer ? 'victory' : 'defeat';
  const selected = state.pieces.find(piece => piece.position === interaction.selectedSite);
  const name = selected && !selected.unknown ? PIECES[selected.type].label : null;
  useEffect(() => {
    if (!state.finished || (!endgame && !replay) || compact) return;
    // A tall results card or a theater can inherit scroll from the preceding screen.
    // Reframe once at entry, never again while scrubbing through the record.
    const frame = requestAnimationFrame(() => {
      const stage = host.current;
      if (!stage) return;
      const focus = stage.clientHeight <= window.innerHeight ? stage : resultPanel.current;
      focus?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [state.finished, endgame?.label, status, replay, compact]);
  const last = state.lastMove;
  const battleText = state.battleOutcome && {ATTACKER:'攻撃側勝利',DEFENDER:'防御側勝利',MUTUAL:'相打ち'}[state.battleOutcome];
  const lastText = last ? `${last.actor === state.viewer ? '自軍' : 'CPU'} ${last.from} → ${last.to}${last.lane ? `（${last.lane}列）` : ''} ${last.type ? PIECES[last.type].label : '不明駒'}` : 'まだ着手はありません';
  // Tied to the zoomed camera, not to the selection, so clearing a selection cannot reflow (and refit) the stage.
  const overview=(replay||(camera==='selected'&&!state.finished))?<BattlefieldOverview state={state}/>:null;
  const presets: readonly [CameraPreset, string, string][] = [['top','真上','真上'],['full','全景','全景'],['front','自軍正面','自軍'],['enemy','敵軍正面','敵軍'],['selected','選択中の駒','選択'],['last','直前の手を追う','前手']];
  const cameras=(<div className="battlefield-cameras" aria-label="カメラ視点">
      {presets.map(([preset,label,short]) => <button key={preset} aria-label={label} aria-pressed={camera === preset} disabled={status !== 'ready' || preset === 'selected' && !interaction.selectedSite || preset === 'last' && !last} onClick={() => { setCamera(preset); setCameras(false); renderer.current?.setCamera(preset);if(!compact)host.current?.scrollIntoView?.({block:'center',behavior:'instant'}); }}>{compact?short:label}</button>)}
    </div>);
  return <section className={'battlefield-panel battlefield-' + status+(compact?' mobile-battlefield':'')+(replay?' chronicle-theater':'')+(expanded?' board-focus':'')+(showCameras?' show-presets':'')} aria-label="三次元戦場">
    <div className="battlefield-header"><strong><span className="field-name">{setup ? '三次元配置戦場' : '三次元戦場'}</span> <small>{setup ? `${state.pieces.length} / 23枚` : `${state.moveCount}手目`}</small></strong>{bookTrigger}
      {compact && !replay && !state.finished && <button className="board-max" aria-pressed={expanded} aria-label={expanded?'盤面を元に戻す':'盤面を拡大'} onClick={toggle}>{expanded?'縮小':'拡大'}</button>}
      {expanded && <button className="presets-toggle" aria-expanded={showCameras} onClick={()=>setCameras(!showCameras)}>視点</button>}<span className={'battlefield-turn'+(state.finished?' is-ended':'')} role="status">{setup ? '配置中' : replay ? '戦史再現 · 全駒公開' : state.finished ? '終局' : state.playerTurn === state.viewer ? busy ? '移動・戦闘を表示中' : 'あなたの手番' : 'CPU手番'}</span><button disabled={status !== 'ready'} onClick={() => { setCamera(homeCamera); renderer.current?.reset(); }}>視点を戻す</button></div>
    {!compact&&cameras}
    <p className="next-action battlefield-next" role="status" aria-label="次の操作">{setup?(interaction.selectedSite?'② 金枠の入れ替え先を選ぶ → 軍議操作で陣形保存・配置確定':'① 自軍駒を選ぶ → ② 入れ替える → ③ 陣形保存・配置確定'):replay?'見どころで場面を選ぶ → 再生 → 速度を変更。操作は下の軍議操作へ。':state.finished?'対局終了。結果を確認し、新しい対局・戦史再現・保存へ。':busy?'移動・戦闘を表示中。完了するまでお待ちください。':state.playerTurn!==state.viewer?'CPUの手番。応手をお待ちください。':interaction.pendingSite?interaction.laneCandidates.length>1&&!interaction.selectedLane?'③ C列／D列を選ぶ → 再タップまたは「確定して実行」':'③ 移動先を再タップ、または「確定して実行」':interaction.selectedSite?'② 金枠の移動先を選ぶ':'あなたの手番 · ① 自軍駒を選ぶ'}{setup&&<button className="secondary" onClick={()=>host.current?.parentElement?.querySelector('.formation-library')?.scrollIntoView({block:'start',behavior:'instant'})}>陣形保存・読込へ</button>}</p>
    {stageHeading&&<div className="compact-story-heading">{stageHeading}</div>}
    <div className="battlefield-stage" ref={host} aria-label="現在の戦場" data-theme={theme} style={{backgroundImage:`linear-gradient(#0a172665,#0a1726b0),url("${stageArt(theme)}")`}}>
      <div className="battlefield-hq" aria-label="本陣の所属と駒">{([state.viewer, state.viewer === 1 ? 2 : 1] as const).map(owner => {
        const own = owner === state.viewer, site = `HQ-P${owner}`;
        const piece = state.pieces.find(p => p.position === site);
        return <span key={owner} className={own ? 'own-hq' : 'enemy-hq'}><strong>{own ? '自軍本陣' : '敵軍本陣'}</strong><small>{site} · {piece ? `${piece.owner === state.viewer ? '自軍' : '敵軍'} ${piece.unknown ? '不明駒' : PIECES[piece.type].label}` : '空き'}</small></span>;
      })}</div>
      {!setup && !replay&&<p className="battlefield-last" aria-label="直前の手"><strong>{state.finished ? '最後の手' : '直前の手'}</strong><span>{lastText}</span>{battleText && (!contact || struck) ? <b className="clash-report">{battleText}</b> : <small>{contact?'交戦中':'発 → 着'}</small>}</p>}
      {busy && !replay && last && <div className="dispatch" data-result={contact?.outcome} data-critical={!!contact?.critical} data-struck={struck}>
        <div role="status" aria-label="交戦速報">
          <small>{contact?.critical ? '激戦' : last.actor === state.viewer ? '自軍' : 'CPU'}　{last.from} → {last.to}</small>
          <strong>{contact?.caption ?? '移動中'}</strong>
          {contact && struck && <b>{contact.outcome==='MUTUAL' ? '相打ち' :
            (contact.outcome==='ATTACKER') === (last.actor===state.viewer) ? '自軍残存' : '敵軍残存'}</b>}
        </div>
        <button onClick={skipAll} aria-label="演出をスキップ">スキップ ⏭</button>
      </div>}
      {special && <div className="epic-cut" data-pace={pace} data-event={special.id} aria-label="特殊演出" role="status">
        <div className="epic-flare" aria-hidden="true"/><div className="epic-cast">{special.roles.map((type,i)=><div key={i} className="epic-portrait" style={portraitStyle(type)} aria-label={pieceLabel(type)}/>)}</div>
        <div className="epic-copy"><small>戦況速報</small><strong>{special.title}</strong><span>{special.line}</span></div>
        {!busy&&<button onClick={skipAll} aria-label="特殊演出をスキップ">スキップ</button>}
      </div>}
      {stageOverlay}
      {state.cinematic?.ending&&<div className="cinema-summary" role="status" aria-label="戦史映画の結末"><small>終章 · 正式棋譜の結末</small><strong>{outcome==='victory'?'自軍の勝利':outcome==='defeat'?'CPUの勝利':'引き分け'}</strong><span>{state.cinematic.summary}</span><span>{lastText}</span></div>}
      {state.finished && endgame && outcome === 'victory' && <VictoryCelebration honor={endgame.honor} quality={quality} fresh={endgame?.fresh}/>}
      {state.finished && endgame && <div ref={resultPanel} className={'result battlefield-result result-'+outcome} role="status" aria-label="対局結果"><span className="result-crest" data-honor={endgame.honor||undefined} aria-hidden="true">{outcome === 'victory' ? (endgame.honor?'★ '+endgame.honor+' ★':'★ 勝鬨 ★') : outcome === 'defeat' ? '◆ 戦いの終わり' : '◇ 両軍健闘'}</span><small>対局終了 · 全駒公開</small><strong>{endgame.label}</strong><p>終局理由：{endgame.reason}</p><p className="endgame-last">最後の手：{lastText}</p><div className="actions">{endgame.onNew && <button className="primary" onClick={endgame.onNew}>{endgame.rematch?'再挑戦':'新しい対局'}</button>}{endgame.onReplay && <button onClick={endgame.onReplay}>戦史再現</button>}{endgame.onSave && <button onClick={endgame.onSave}>結果を保存</button>}</div></div>}
      {status !== 'ready' && <p className="battlefield-status" role={status === 'error' ? 'alert' : 'status'}>{status === 'error' ? '三次元表示を利用できません。二次元盤面で続けられます。' : '戦場を読み込んでいます…'}</p>}
    </div>
    {replay&&!compact&&<aside className="theater-narrator">{caption}</aside>}
    <div className={compact?"compact-controls":"battlefield-controls"}>{compact&&cameras}
    {expanded && <div className="focus-report">
      <span>{last ? lastText : setup ? '配置中' : '開戦'} {contact && !struck ? '交戦中' : battleText}</span>
      <small>{([state.viewer,state.viewer===1?2:1] as const).map(owner=>{
        const piece=state.pieces.find(p=>p.position==='HQ-P'+owner);
        return <span key={owner}>{owner===state.viewer?'自軍':'敵軍'}本陣　{!piece?'空':piece.unknown?'？':PIECES[piece.type].label}</span>;
      })}</small>
    </div>}
    {playback&&<div className="theater-playback">{playback}</div>}
    {compact&&<div className={"mobile-primary"+(overview?" has-overview":"")} role="region" aria-label="主要COMMAND">{interaction.laneCandidates.length>1&&<div className="mobile-lanes" aria-label="三次元の使用列">{interaction.laneCandidates.map(lane=><button key={lane} aria-label={`三次元 ${lane}列`} aria-pressed={interaction.selectedLane===lane} disabled={!interaction.interactionEnabled||busy} onClick={()=>onLaneSelect(lane)}>{lane}列を通る</button>)}</div>}<div className="mobile-primary-row"><CompactPiecePicker state={state} busy={busy} onSiteSelect={onSiteSelect}/>{primaryCommands?.(()=>setDetailsOpen(true))}<button ref={moreButton} aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(v=>!v)}><span>保存・</span><wbr/><span>設定</span></button></div>{overview}<small className="mobile-operation" role="status">{setup?selected?<><strong className="compact-selected-name">{name} {interaction.selectedSite}</strong> · 入れ替え先を選ぶ</>:'23/23 · 開始可能 · 駒を2枚選んで交換':replay?'見どころ・解説は「保存・設定」へ':state.finished?'結果を確認して次の対局へ':busy?'移動・戦闘を表示中':state.playerTurn!==state.viewer?'CPUの応手を待つ':interaction.pendingSite?interaction.laneCandidates.length>1&&!interaction.selectedLane?'C/D列を選ぶ → 確定':<>{name} {interaction.selectedSite} → {interaction.pendingSite}{interaction.selectedLane?'・'+interaction.selectedLane+'列':''} · 再タップまたは確定で実行</>:selected?<><strong className="compact-selected-name">{name} {interaction.selectedSite}</strong> · 移動先 {new Set(interaction.legalTargets).size}地点</>:'自軍駒 → 移動先 → 再タップで確定'}</small></div>}
    </div>
    <div className="battlefield-guide"><span>{setup ? '2枚をタップ／駒をドラッグして交換' : replay ? '発 → 着の軌跡と解説で追体験 · 見どころから移動できます' : state.finished ? '最後の手を確認し、戦史再現や保存へ' : '駒→移動先→再タップで確定／ドラッグで着手'}</span><span>視点は上のボタンで変更 · 回転・拡大の誤操作なし</span></div>
    {!compact&&interaction.laneCandidates.length > 1 && <div className="battlefield-lanes" aria-label="三次元の使用列">{interaction.laneCandidates.map(lane => <button key={lane} aria-pressed={interaction.selectedLane === lane} disabled={!interaction.interactionEnabled} onClick={() => onLaneSelect(lane)}>三次元 {lane}列</button>)}</div>}
    <p className="battlefield-selection" role="status">{setup ? interaction.selectedSite ? `${name} ${interaction.selectedSite}・金枠が交換先` : '自軍23枚のみ表示・CPU配置は非表示' : replay ? '鑑賞専用・着手と保存状態は変更されません' : state.finished ? '終局・全駒公開' : busy ? '移動・戦闘を表示中・操作は少しお待ちください' : !interaction.interactionEnabled ? 'CPUの手番' : interaction.pendingSite ? `${name} ${interaction.selectedSite} → ${interaction.pendingSite}・確定待ち` + (interaction.laneCandidates.length > 1 && !interaction.selectedLane ? '・使用列を選択' : `${interaction.selectedLane ? `・${interaction.selectedLane}列` : ''}・再タップで実行`) : interaction.selectedSite ? `${name} ${interaction.selectedSite}・移動可能 ${new Set(interaction.legalTargets).size}地点` : '青＝自軍 / 赤＝敵軍 · 金枠＋移＝合法移動先'}</p>
    <div className={compact?'mobile-details':'battlefield-extras'} hidden={compact&&!detailsOpen} role={compact?'region':undefined} aria-label={compact?'戦場の詳細操作':undefined}>
    {compact&&<div className="mobile-sheet-header"><strong>保存・参謀・設定</strong><button onClick={()=>{setDetailsOpen(false);moreButton.current?.focus();}}>詳細を閉じる</button></div>}
    <details className="battlefield-settings"><summary>戦場設定 · {quality === 'light' ? '軽量' : quality === 'high' ? '高品質' : '標準'}</summary>
      {!replay && <label>着手演出 <select aria-label="着手演出" disabled={busy} value={pace} onChange={event=>{
        const value=Number(event.target.value) as Pace;
        if(value!==pace&&special){stopEffects();stopVoice();setSpecial(null);}
        setPace(value);
        try {localStorage.setItem(PACE_KEY,String(value));} catch {setSettingError('着手演出の設定は今回だけ有効です。');}
      }}><option value="1">標準</option><option value="2">豪華</option><option value="0">簡易（省略）</option></select></label>}<label>戦場 <select aria-label="戦場デザイン" value={theme} disabled={busy} onChange={e=>{const value=e.target.value as FieldTheme;setTheme(value);try{localStorage.setItem('military-chess:cinematic-theme',value);}catch{/* optional */}}}>{Object.entries(THEMES).map(([key,t])=><option key={key} value={key}>{t.name}</option>)}</select></label><label>駒表示 <select aria-label="駒表示" value={piecePresentation} disabled={busy} onChange={e=>{const v=e.target.value as PiecePresentation;setPiecePresentation(v);try{localStorage.setItem('military-chess:piece-presentation',v);}catch{/* optional */}}}><option value="anime">アニメ駒</option><option value="sculpted">立体駒（彫刻風）</option></select></label><label>描画品質 <select aria-label="描画品質" disabled={busy} value={settings.quality} onChange={e=>setSettings(v=>({...v,quality:e.target.value as QualityChoice}))}><option value="auto">自動</option><option value="high">高品質</option><option value="standard">標準</option><option value="light">軽量</option></select></label><label><input aria-label="戦況レイヤー" type="checkbox" checked={settings.overlay} disabled={busy} onChange={e=>setSettings(v=>({...v,overlay:e.target.checked}))}/>戦況レイヤー</label><small>敵の接近位置・突破口・公開情報の経路。敵の攻撃範囲や勝率ではありません。</small>{settings.overlay&&<p role="status">自軍本陣付近の敵 {approachingEnemies(state).length}枚 · 選択駒の合法地点 {new Set(state.interaction.legalTargets).size}か所</p>}{settingError&&<p role="status">{settingError}</p>}</details>
    {(!replay||compact)&&caption}
    <details className="battlefield-key"><summary>駒の見分け方</summary><p><span className="rank-key generals">⬡ 金＝将官・飾緒</span><span className="rank-key colonels">● 銀＝佐官・礼装</span><span className="rank-key officers">■ 水色＝尉官・軽装</span> · 各群の印は強い順に3・2・1。敵の不明駒は共通外見です。</p><PieceLegend/></details>
    {(!compact||!primaryCommands)&&<div className="battlefield-viewport"><div className="battlefield-primary">{primaryControls}{overview}</div></div>}
    {commands}
    {compact&&<>{!replay&&<details className="mobile-rules"><summary>詳細ルール</summary><RuleReference side="left" placement={setup}/><RuleReference side="right" placement={setup}/></details>}{secondaryContent}</>}
    {(replay||state.finished)&&<div className="battlefield-capture actions"><button disabled={status!=='ready'||captureBusy} onClick={()=>void saveScene()}>名場面を保存</button><button disabled={status!=='ready'||captureBusy} onClick={()=>void saveScene(true)}>名場面を共有</button>{captureNotice&&<span role="status">{captureNotice}</span>}</div>}
    </div>
    {notebook}
    <ul className="battlefield-sr" aria-label="三次元表示中の駒">{state.pieces.map(piece => <li key={piece.position}>{piece.position} {piece.owner === state.viewer ? '自軍' : '敵軍'} {piece.unknown ? '不明' : PIECES[piece.type].label}</li>)}</ul>
  </section>;
}
