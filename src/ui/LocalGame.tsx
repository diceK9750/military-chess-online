import { cinematicEvent } from '../cinematic/events';
import { OptionalPanel } from './OptionalPanel';
import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { BattlefieldView } from '../battlefield3d/BattlefieldView';
import { toBattlefieldView } from '../battlefield3d/state';
import { playCpuTurn } from '../cpu/turn';
import type { Difficulty } from '../cpu/strategy';
import { applyMove } from '../game/game';
import { legalMoves } from '../game/movement';
import { PIECES } from '../game/pieces';
import type { EndReason, GameEvent, GameState, Move, Piece, Player, Result, Site } from '../game/types';
import { Board } from './Board';
import { PieceFace } from './PieceFace';
import { RuleReference } from './RuleReference';
import { Intelligence, readIntelligence, INTELLIGENCE_KEY } from './Intelligence';
import { tacticalView, recommendations } from '../intelligence/public';
import { inferEnemies } from '../intelligence/inference';
import { Chronicle } from './Chronicle';
import { CommandDeck } from './CommandDeck';
import { playCue, playVictory } from './sound';
import {useMobileScreen} from '../battlefield3d/viewport';

import { useNotebook } from '../tactical/useNotebook';
import { command, officers } from '../strategic/command';
import { missions, type Mission } from '../strategic/operations';
import { study } from '../strategic/analysis';
import { Report, useRecord } from '../strategic/Report';
import { scorePhase, phaseEvent } from '../strategic/march';
import { changeFor } from '../tactical/tracks';
const Notebook = lazy(()=>import('../tactical/FieldJournal'));

const reasons: Record<EndReason, string> = { HQ_CAPTURE: '敵司令部を占領', CAPTURERS_ELIMINATED: '片側の占領可能駒が全滅', BOTH_CAPTURERS_ELIMINATED: '双方の占領可能駒が全滅', NO_LEGAL_MOVES_BOTH: '双方に合法手なし', FIFTY_NONCOMBAT_MOVES: '戦闘なし50手' };
function reasonText(result: Result, mode: 'debug' | 'cpu'): string {
  if (mode === 'cpu' && result.reason === 'HQ_CAPTURE') return result.winner === 1 ? 'あなたがコンピューターの司令部を占領' : 'コンピューターがあなたの司令部を占領';
  if (mode === 'cpu' && result.reason === 'CAPTURERS_ELIMINATED') return result.winner === 1 ? 'コンピューターの司令部占領可能駒が全滅' : 'あなたの司令部占領可能駒が全滅';
  return reasons[result.reason];
}
function eventText(event: GameEvent, mode: 'debug' | 'cpu'): string {
  const side = (actor: Player) => mode === 'cpu' ? actor === 1 ? 'あなた' : 'コンピューター' : `P${actor}`;
  if (event.kind === 'START') return `${side(event.firstPlayer)}が先手で開始`;
  if (event.kind === 'AUTO_PASS') return `${side(event.actor)}は合法な移動がないため、自動的に手番が移りました`;
  if (event.kind === 'END') return `終局：${reasonText(event.result, mode)}`;
  const battle = event.battle ? mode === 'cpu' ? {
    ATTACKER: event.actor === 1 ? 'あなたの駒が勝利' : 'あなたの駒が敗北',
    DEFENDER: event.actor === 1 ? 'あなたの駒が敗北' : 'あなたの駒が勝利',
    MUTUAL: '相打ち',
  }[event.battle] : { ATTACKER: '攻撃側勝利', DEFENDER: '防御側勝利', MUTUAL: '相打ち' }[event.battle] : null;
  return `${event.moveNumber}手目 ${side(event.actor)} ${event.move.from} → ${event.move.to}${event.move.lane ? `（${event.move.lane}列）` : ''}${battle ? `：${battle}` : '：移動'}`;
}

/** The complete initial position is used only after a local CPU match ends. */
function battleDisclosures(events: readonly GameEvent[], initialPieces: readonly Piece[]): string[] {
  const positions = new Map(initialPieces.map(piece => [piece.id, piece.position]));
  const lines: string[] = [];
  for (const event of events) {
    if (event.kind !== 'MOVE') continue;
    const attacker = initialPieces.find(piece => positions.get(piece.id) === event.move.from);
    const defender = initialPieces.find(piece => positions.get(piece.id) === event.move.to);
    if (!attacker) continue;
    if (defender && event.battle) lines.push(`${event.moveNumber}手目 ${event.move.to}：${PIECES[attacker.type].label} 対 ${PIECES[defender.type].label}（${{ ATTACKER: '攻撃側勝利', DEFENDER: '防御側勝利', MUTUAL: '相打ち' }[event.battle]}）`);
    positions.set(attacker.id, event.battle === 'DEFENDER' || event.battle === 'MUTUAL' ? null : event.move.to);
    if (defender && event.battle !== 'DEFENDER') positions.set(defender.id, null);
  }
  return lines;
}

export function LocalGame({ mission, notebookId, initial, onChange, mode = 'debug', difficulty = 'easy', cpuSeed = 0, initialPlacements, onNewGame, onSave, onTitle, recordedAt }: {
  mission?:Mission; notebookId?: string; initial: GameState; onChange?(game: GameState): void; mode?: 'debug' | 'cpu'; difficulty?: Difficulty; cpuSeed?: number;
  initialPlacements?: { readonly p1: readonly Piece[]; readonly p2: readonly Piece[] }; onNewGame?(): void; onSave?(): void; onTitle?(): void; recordedAt?: string;
}) {
  const [game, setGame] = useState(initial);
  const [fallback, setFallback] = useState(false);
  const [intelligence, setIntelligence] = useState(readIntelligence);
  const [analysisSite, setAnalysisSite] = useState<Site|null>(null);
  const [replayStart,jump]=useState(0);
  const [replaying,setReplaying]=useState(false);const mobile=useMobileScreen();
  const replayFocusReturn = useRef(false);
  const moveFocusReturn = useRef(false);
  const gameHeadingRef = useRef<HTMLHeadingElement>(null);
  const [celebrated,setCelebrated]=useState(false);
  const openedFinished=useRef(initial.result!==null);
  const [guide,setGuide]=useState(()=>{try{return localStorage.getItem('military-chess-guide-v1')!=='done';}catch{return true;}});
  const heardMove=useRef(initial.moveCount);
  useEffect(()=>{if(game.moveCount===heardMove.current)return;heardMove.current=game.moveCount;const last=[...game.events].reverse().find(e=>e.kind==='MOVE');if(game.result?.winner===1&&mode==='cpu')playVictory();else if (game.result) playCue('end');
    else if (!last?.battle) playCue('move');
    else if (fallback || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) playCue('battle');
  },[game,mode,fallback]);
  useEffect(()=>{if(game.moveCount>0){setGuide(false);try{localStorage.setItem('military-chess-guide-v1','done');}catch{/* Optional. */}}},[game.moveCount]);
  const [animating, setAnimating] = useState(false);
  const animationBusy = useRef(false);
  const [perspective, setPerspective] = useState<Player>(1);
  const publicView = useMemo(()=>tacticalView(game,mode==='cpu'?1:perspective,initialPlacements?.[mode==='cpu'||perspective===1?'p1':'p2']),[game,mode,perspective,initialPlacements]);
  const phase=scorePhase(publicView);
  useEffect(()=>{window.dispatchEvent(new CustomEvent(phaseEvent,{detail:phase}));},[phase]);
  useEffect(()=>()=>{window.dispatchEvent(new CustomEvent(phaseEvent,{detail:0}));},[]);
  const journal=useNotebook(notebookId,publicView);
  const hypotheses = useMemo(()=>inferEnemies(publicView),[publicView]);
  const review=useMemo(()=>mode==='cpu'&&notebookId&&game.result&&initialPlacements?
    study(game,initialPlacements,journal.props.book,notebookId,mission):null,
    [mode,notebookId,game,initialPlacements,journal.props.book,mission]);
  const list=useRecord(review);
  const signal=useMemo(()=>{
    if(game.result||mode!=='cpu'||!publicView.moveCount)return;
    const track=journal.props.tracks.all.find(t=>t.at&&t.actions.at(-1)===publicView.moveCount);
    const target=track&&hypotheses.find(t=>t.position===track.at);
    if(!track||!target)return;
    const d=changeFor(publicView,track,target);
    if(d.before>d.now)return {site:target.position,text:target.position+' 候補 '+d.before+' → '+d.now+'種'};
  },[game.result,mode,publicView,hypotheses,journal.props.tracks]);
  const [selected, setSelected] = useState<Site | null>(null);
  const [pending, setPending] = useState<Move[]>([]);
  const [lane, setLane] = useState<'C' | 'D' | undefined>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cpuFailed, setCpuFailed] = useState(false);
  const [cpuRetry, setCpuRetry] = useState(0);
  const cpuAttempt = useRef<{ game: GameState; difficulty: Difficulty; seed: number; failed: boolean; completed: boolean } | null>(null);
  const retryRequested = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const confirmRef = useRef<HTMLHeadingElement>(null);
  const battlefieldInput = useRef(false);
  const committedMoveCount = useRef<number | null>(null);
  const cpuThinking = mode === 'cpu' && game.turn === 2 && game.result === null;
  const moves = game.turn && !cpuThinking ? legalMoves(game.pieces, game.turn) : [];
  const targets = moves.filter(m => m.from === selected).map(m => m.to);
  const latestMove = [...game.events].reverse().find(event => event.kind === 'MOVE');
  const latestEvent = game.events.at(-1);
  const latestPass = latestEvent?.kind === 'AUTO_PASS' ? latestEvent : game.events.at(-2)?.kind === 'AUTO_PASS' ? game.events.at(-2) : null;
  const selectedPiece = selected === null ? undefined : game.pieces.find(piece => piece.position === selected);
  const targetPiece = pending.length ? game.pieces.find(piece => piece.position === pending[0].to) : null;

  useEffect(() => {
    // Do not overwrite the human move while the battlefield is showing contact.
    if (!cpuThinking || animating || animationBusy.current) return;
    const previous = cpuAttempt.current;
    // Failed/completed snapshots never run again because of a parent re-render.
    if (previous?.game === game && (previous.failed || previous.completed) && !retryRequested.current) return;
    const request = previous?.game === game ? previous : {
      game, difficulty, seed: (cpuSeed + Math.imul(game.moveCount + 1, 0x9e3779b9)) >>> 0,
      failed: false, completed: false,
    };
    retryRequested.current = false;
    const timer = setTimeout(() => {
      cpuAttempt.current = request;
      let next: GameState;
      try {
        next = mission ? applyMove(request.game,command(tacticalView(request.game,2,initialPlacements?.p2),mission.officer,request.difficulty,request.seed))
          : playCpuTurn(request.game, 2, request.difficulty, request.seed);
      } catch {
        request.failed = true;
        setCpuFailed(true);
        setError('コンピューターの着手を処理できませんでした。同じ局面から再試行できます。');
        return;
      }
      request.completed = true;
      request.failed = false;
      setCpuFailed(false);
      setGame(next);
      setError('');
      // Notification/storage failure is not a failed move: never replay it.
      try { onChangeRef.current?.(next); }
      catch { setError('着手は完了しましたが、保存などの更新通知に失敗しました。'); }
    }, 80);
    return () => clearTimeout(timer);
  }, [cpuThinking, game, difficulty, cpuSeed, cpuRetry, animating, mission, initialPlacements]);
  function retryCpu() {
    const request = cpuAttempt.current;
    if (!cpuThinking || !request?.failed || request.completed || request.game !== game || retryRequested.current) return;
    retryRequested.current = true;
    request.failed = false; // Synchronous lock also covers rapid repeated clicks.
    setCpuFailed(false);
    setError('');
    setCpuRetry(value => value + 1);
  }
  useEffect(() => { if (pending.length && !battlefieldInput.current) confirmRef.current?.focus(); battlefieldInput.current = false; }, [pending]);
  useEffect(() => {
    if (!replaying && replayFocusReturn.current) {
      replayFocusReturn.current = false;
      gameHeadingRef.current?.focus();
    }
  }, [replaying]);
  useEffect(() => { if (moveFocusReturn.current) { moveFocusReturn.current = false; gameHeadingRef.current?.focus(); } }, [game]);

  function select(site: Site) {
    if (game.result || cpuThinking || animationBusy.current) return;
    const own = game.pieces.find(piece => piece.position === site && piece.owner === game.turn);
    if (own) {
      playCue('select');
      setSelected(selected === site ? null : site); setPending([]); setLane(undefined); setNotice('');
      return;
    }
    if (pending.length && pending[0].to === site) { if (chosen) execute(); return; }
    const candidates = moves.filter(move => move.from === selected && move.to === site);
    if (candidates.length) { setPending(candidates); setLane(candidates.length === 1 ? candidates[0].lane : undefined); setNotice(''); return; }
    // Illegal sites leave the current selection unchanged.
  }
  const chosen = pending.find(move => move.lane === lane);
  function commit(move: Move | undefined) {
    if (!move || cpuThinking || animationBusy.current || game.result || committedMoveCount.current === game.moveCount) return;
    try { const next = applyMove(game, move); committedMoveCount.current = game.moveCount; moveFocusReturn.current = true; setGame(next); onChange?.(next); setSelected(null); setPending([]); setLane(undefined); setError(''); setNotice(''); }
    catch { setError('この手は実行できません。駒と移動先を選び直してください。'); }
  }
  function execute() { commit(chosen); }
  function dragStart(site: Site) {
    if (game.result || cpuThinking || animationBusy.current || !game.pieces.some(p => p.position === site && p.owner === game.turn)) return;
    battlefieldInput.current = true;
    setSelected(site); setPending([]); setLane(undefined); setNotice('');
  }
  function drop(from: Site, to: Site, column?: 'C' | 'D') {
    if (game.result || cpuThinking || animationBusy.current) return;
    const candidates = moves.filter(move => move.from === from && move.to === to);
    const move = candidates.length === 1 ? candidates[0] : candidates.find(m => m.lane === column);
    if (move) { commit(move); return; }
    if (candidates.length) { setSelected(from); setPending(candidates); setLane(undefined); }
    else setNotice('移動できない地点です。駒は元の位置に戻りました。');
  }
  function cancel() { setSelected(null); setPending([]); setLane(undefined); setNotice('選択を解除しました。');  gameHeadingRef.current?.focus();}
  // Stable across animation feedback: UI updates must not restart a running animation.
  const epic = useMemo(()=>cinematicEvent(publicView,game.result),[publicView,game.result]);
  const battlefieldState = useMemo(() => toBattlefieldView(game, mode === 'cpu' ? 1 : perspective, {
    selectedSite: selected, legalTargets: targets, pendingSite: pending[0]?.to ?? null,
    laneCandidates: pending.flatMap(move => move.lane ? [move.lane] : []), selectedLane: lane,
    interactionEnabled: !cpuThinking && !game.result,
  }, mode==='cpu'&&intelligence&&!game.result ? {routes:recommendations(publicView).map(r=>r.move),hypotheses:hypotheses.map(h=>({position:h.position,count:h.candidates.length})),focusSite:analysisSite} : undefined, initialPlacements ? [...initialPlacements.p1, ...initialPlacements.p2] : []), [game, mode, perspective, selected, pending, lane, cpuThinking, intelligence, publicView, hypotheses, analysisSite, initialPlacements]);
  const field=useMemo(()=>mode==='cpu' && !game.result && journal.marks.length ?
    {...battlefieldState,marks:journal.marks}:battlefieldState,[battlefieldState,mode,game.result,journal.marks]);
  const resultLabel = game.result ? game.result.winner ? mode === 'cpu' ? game.result.winner === 1 ? 'あなたの勝利' : 'あなたの敗北' : `P${game.result.winner}の勝利` : '引き分け' : null;
  const primaryControls = pending.length > 0 ? <div className="confirm" aria-label="着手確認">
      <h3 ref={confirmRef} tabIndex={-1}>この手を実行しますか？</h3><p><strong>{selectedPiece ? PIECES[selectedPiece.type].label : '駒'}</strong>を <strong>{pending[0].from}</strong> から <strong>{pending[0].to}</strong> へ動かします。</p>
      {targetPiece && <p className="battle-warning">戦闘になります。相手の駒種類は分かりません。</p>}
      {pending.length === 2 && <fieldset><legend>通る列を選択</legend>{(['C', 'D'] as const).map(column => <label key={column}><input type="radio" name="lane" disabled={animating || cpuThinking} value={column} checked={lane === column} onChange={() => setLane(column)} />{column}列を通る</label>)}</fieldset>}
      {pending.length === 1 && lane && <p>{lane}列を通ります（合法な列を自動選択）。</p>}
      {chosen && <p className="muted">移動先をもう一度押しても確定できます。</p>}
      <div className="actions"><button className="secondary" disabled={animating || cpuThinking} onClick={() => { setPending([]); setLane(undefined); gameHeadingRef.current?.focus(); }}>選び直す</button><button className="secondary" disabled={animating || cpuThinking} onClick={cancel}>選択を解除</button><button className="primary" disabled={!chosen || animating || cpuThinking} onClick={execute}>確定して実行</button></div>
    </div> : !game.result && <div className="move-prompt"><p className="notice" role="status">{cpuThinking ? cpuFailed ? 'コンピューターの着手が停止しています。再試行してください。' : 'コンピューターが考えています。' : notice || (selectedPiece ? `${PIECES[selectedPiece.type].label}（${selected}）を選択中。金枠の移動先を選んでください。` : '自分の駒を選ぶと、移動できる地点を金枠で表示します。')}</p>{selected && !cpuThinking && <button className="secondary" disabled={animating || cpuThinking} onClick={cancel}>選択を解除</button>}</div>;
  const directive=mission&&missions[mission.index];
  const chief=mission&&officers[mission.officer];
  const guidance=mission&&chief?chief.name+'「'+chief.lines[latestMove?.kind==='MOVE'&&latestMove.battle?1:0]+'」 '+(directive?.[1]??chief.style):undefined;
  const task=directive&&mission?.index===0?(game.moveCount===0?'初陣 · B4の飛行機 → B5 を二度押す':
    game.moveCount<4?'作戦帳で敵の移動を確認しよう':'将官・佐官で敵本陣を目指そう'):directive?.[0]??chief?.name;
  const openBook=(at:Site|null)=>journal.setSite(journal.suggest(at??signal?.site??null));
  const notebookButton = mode==='cpu' && initialPlacements && <button className="book-trigger" aria-haspopup="dialog"
    aria-label={game.result?'推理の答え合わせ':'作戦帳'} disabled={animating || cpuThinking}
    onClick={()=>openBook(pending[0]?.to??analysisSite)}>
    <span aria-hidden="true">✧ </span>{game.result?'答え合わせ':'作戦帳'}{journal.props.warning && ' !'}
  </button>;
  const commands = <CommandDeck><div className="actions command-utilities">{fallback && notebookButton}{onSave && <button onClick={onSave}>対局を保存</button>}{onTitle && <button onClick={onTitle}>{mission?'作戦本部へ':'タイトルへ'}</button>}<button onClick={() => {const menu=document.querySelector<HTMLDetailsElement>('.audio-menu');if(menu)menu.open=true;document.getElementById('audio-controls')?.scrollIntoView({block:'nearest'});}}>音の設定</button></div>
    {mode==='cpu'&&<Intelligence view={publicView} enabled={intelligence} hypotheses={hypotheses} focus={analysisSite}
      memo={game.result ? undefined : journal.summary} inspect={game.result || animating || cpuThinking || !initialPlacements ? undefined : openBook} onFocus={setAnalysisSite} onToggle={()=>{playCue('analysis');setIntelligence(value=>{const next=!value;try{localStorage.setItem(INTELLIGENCE_KEY,String(next));}catch{/* Optional preference only. */}return next;});}} />}
    {mode==='cpu'&&guide&&!game.result&&<small className="first-guide">自軍→金枠→再タップ、または駒をドラッグ。視点はボタンで切り替え。</small>}
<div className="play-main">
    <div className="toolbar">{mode === 'debug' && <label>盤面の向き <select aria-label="盤面の向き" value={perspective} onChange={event => setPerspective(Number(event.target.value) as Player)}><option value="1">P1を下側</option><option value="2">P2を下側</option></select></label>}<span className="muted">戦闘なし {game.noncombatCount} / 50手</span></div>
    {fallback && <p className="board-guide">上が{mode === 'cpu' ? 'コンピューター' : 'P2'}側、下が{mode === 'cpu' ? 'あなた' : 'P1'}側。B列・E列が突破口です。</p>}
    {fallback && <Board pieces={game.pieces} perspective={mode === 'cpu' ? 1 : perspective} selected={selected} pendingSite={pending[0]?.to} targets={targets} concealOwner={mode === 'cpu' && !game.result ? 2 : undefined} humanSide={mode === 'cpu' ? 1 : undefined} lastMove={latestMove?.kind === 'MOVE' ? latestMove.move : undefined} battleSite={latestMove?.kind === 'MOVE' && latestMove.battle ? latestMove.move.to : undefined} routeLane={pending.length ? lane : undefined} disabled={cpuThinking || !!game.result} onSelect={site => { battlefieldInput.current = false; select(site); }} />}
    {fallback && <div className="board-legend" aria-label="盤面の記号"><span>太枠＝選択中</span><span>金枠＝移動先</span><span>発／着＝直前の移動</span><span>戦＝戦闘地点</span></div>}
    {fallback && primaryControls}
    {!fallback && selected && !pending.length && <details className="destination-list"><summary>移動先一覧（{new Set(targets).size}地点）</summary><div className="actions">{[...new Set(targets)].map(site => <button key={site} data-target={site} disabled={animating || cpuThinking} onClick={() => select(site)}>{site}</button>)}</div></details>}
    <details className="own-piece-list"><summary>自軍の駒から選ぶ</summary><div className="actions">{game.pieces.filter(piece => piece.owner === (mode === 'cpu' ? 1 : perspective) && piece.position !== null).map(piece => <button key={piece.id} type="button" data-own-site={piece.position!} aria-pressed={selected === piece.position} disabled={animating || cpuThinking || !!game.result || piece.owner !== game.turn} onClick={() => select(piece.position!)}><PieceFace type={piece.type} /><span>{piece.position}</span></button>)}</div></details>
    {error && <p role="alert">{error}</p>}
    {cpuThinking && cpuFailed && (!mobile||fallback) && <button type="button" onClick={retryCpu}>コンピューターの着手を再試行</button>}

    </div>
  </CommandDeck>;
  const historyContent=<>
    <details className="history" aria-label="対局履歴"><summary>対局履歴（{game.events.length}件）</summary><ol>{game.events.map((event, index) => <li key={index}>{eventText(event, mode)}</li>)}</ol>{!game.events.length && <p>検証用の盤面です。駒を選んで開始できます。</p>}</details>
    {game.result && mode === 'cpu' && initialPlacements && <details className="postgame"><summary>終局後の全駒・初期配置・戦闘を確認</summary><p>この対局は終了したため、両軍の情報を表示します。</p>{([1, 2] as const).map(side => <div key={side}><h3>{side === 1 ? 'あなた' : 'コンピューター'}の初期配置</h3><ul>{initialPlacements[side === 1 ? 'p1' : 'p2'].map(piece => <li key={piece.id}>{piece.position}：{PIECES[piece.type].label}</li>)}</ul></div>)}<h3>戦闘の双方の駒種類</h3><ol>{battleDisclosures(game.events, [...initialPlacements.p1, ...initialPlacements.p2]).map((line, index) => <li key={index}>{line}</li>)}</ol><p>全着手は上の対局履歴で確認できます。</p></details>}
  </>;
  if(game.result&&replaying&&initialPlacements)return <Chronicle startAt={replayStart} onSave={onSave} onTitle={onTitle} recordedAt={recordedAt} game={game} initial={initialPlacements} onClose={()=>{replayFocusReturn.current=true;setReplaying(false);jump(0);}}/>;
  const notebook = journal.site && initialPlacements && <OptionalPanel title="作戦帳" close={()=>journal.setSite(null)}>
    <Notebook {...journal.props} dispatch={guidance} review={review&&<Report result={review} list={list}
        jump={n=>{journal.setSite(null);setCelebrated(true);jump(n);setReplaying(true);}}/>} initial={journal.site} close={()=>journal.setSite(null)}
      answers={game.result ? new Map(initialPlacements.p2.flatMap(p=>p.position ? [[p.position,p.type] as const] : [])) : undefined}/>
  </OptionalPanel>;
  return <section className="game-screen">
    <div className="section-heading"><div><p className="eyebrow">02 / {mode === 'cpu' ? '対CPU戦' : '開発用対局'}</p><h2 ref={gameHeadingRef} tabIndex={-1}>{game.result ? '対局終了' : cpuThinking ? 'CPUの手番' : mode === 'cpu' ? 'あなたの手番' : `P${game.turn}の手番`}</h2></div><span className="badge">{game.moveCount}手</span></div>
    <div className="triple-layout play-layout"><RuleReference side="left" /><div className={"game-surfaces" + (fallback ? " has-fallback" : "")}>
<BattlefieldView stageOverlay={!game.result&&!selected&&!animating&&!cpuThinking&&mode==='cpu'&&(signal||task)?
      <span key={game.moveCount} className="intel-signal">{signal?.text??task}</span>:undefined} notebook={notebook} bookTrigger={!fallback && notebookButton} compactMode={mode==='cpu'} secondaryContent={historyContent} primaryCommands={()=><>{cpuFailed&&<button onClick={retryCpu} aria-label="コンピューターの着手を再試行">CPU再試行</button>}{!game.result&&<>{pending.length>0&&<button disabled={animating||cpuThinking} onClick={()=>{setPending([]);setLane(undefined);}}>選び直す</button>}<button aria-label="選択を解除" disabled={!selected||animating||cpuThinking} onClick={cancel}>解除</button><button className="primary" aria-label="確定して実行" disabled={!chosen||animating||cpuThinking} onClick={execute}>確定</button></>}</>} commands={commands} primaryControls={!fallback ? primaryControls : undefined} epic={epic} state={field} endgame={game.result ? { honor:review?.crest, rematch:!!mission, fresh: !openedFinished.current&&!celebrated, label: resultLabel!, reason: reasonText(game.result, mode), onNew: mode === 'cpu' ? onNewGame : undefined, onReplay: mode === 'cpu' && initialPlacements ? () => {setCelebrated(true);setReplaying(true);} : undefined, onSave } : undefined} onDragStart={dragStart} onPieceDrop={drop} onSiteSelect={site => { if(publicView.pieces.some(p=>!p.known&&p.position===site))setAnalysisSite(site); battlefieldInput.current = true; select(site); }} onLaneSelect={column => { if (!animationBusy.current && !cpuThinking && !game.result && pending.some(move => move.lane === column)) setLane(column); }} onUnavailable={() => setFallback(true)} onAnimationChange={active => { animationBusy.current = active; setAnimating(active); }} />
    </div><RuleReference side="right" /></div>
    {cpuThinking && <p className="thinking" role="status">{cpuFailed ? 'コンピューターの着手が停止しています。軍議操作から再試行できます。' : 'コンピューターが考えています。盤面は着手後に操作できます。'}</p>}
    {latestMove?.kind === 'MOVE' && <p className="latest-event" role="status"><strong>直前の着手</strong><span>{eventText(latestMove, mode)}</span></p>}
    {latestPass && <p className="pass-event" role="status">{eventText(latestPass, mode)}</p>}
    {(mode!=='cpu'||!mobile||fallback)&&historyContent}
  </section>;
}



