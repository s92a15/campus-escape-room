import { Reading, ReadingName, ReadingTitle, useReading, ZhuyinButton } from '../../components/ui/Reading';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, QrCode, Users, GraduationCap, UserRound, Ticket, WandSparkles } from 'lucide-react';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { PlayerManualButton } from './PlayerManualButton';
import { applyTheme, themeArt, THEMES } from '../../themes/themes';
import { isDemoMode } from '../../services/backendConfig';
import {
  cleanRoomCode, isRoomCode, limitPlayerName, playerNameError, playerNameLimit, prepareJoin,
  roomCodeError, scannedRoomCode, teamChoiceError, type RoomInfo,
} from '../../lib/joinForm';
import { SEED_ROOM_CODE } from '../../data/demoRoom';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { useImeInput } from '../../components/ui/useImeInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from './playerSession';
import { errorMessage, useAction } from '../../lib/useAction';
import type { PlayerSession } from '../../types/domain';

const GameBackdrop = lazy(() => import('./GameBackdrop')
  .then(module => ({ default: module.GameBackdrop }))
  .catch(() => ({ default: () => <></> })));

function draftField(key: 'room' | 'name', value?: string) {
  try {
    if (value === undefined) return sessionStorage.getItem(`join:${key}`) ?? '';
    if (value) sessionStorage.setItem(`join:${key}`, value);
    else sessionStorage.removeItem(`join:${key}`);
    return value;
  } catch {
    return '';
  }
}

function enterGame(session: PlayerSession) {
  savePlayerSession(session);
  draftField('room', '');
  draftField('name', '');
}

type SavedEntry = { kind: 'saved'; session: PlayerSession; name: string };
type Entry = SavedEntry | { kind: 'checking' | 'join' | 'restart' };

function indexedSession(code: string) {
  try {
    const roomId = localStorage.getItem(`expedition:room:${code}`);
    return roomId ? loadPlayerSession(roomId) : null;
  } catch { return null; }
}

async function lookupRoom(code: string, signal: AbortSignal, restart = false): Promise<SavedEntry | { kind: 'room'; info: RoomInfo | null }> {
  const local = !restart && indexedSession(code);
  const cached = local && (await import('../../services/offlineGame')).restoreGame(local);
  const fallback: SavedEntry | null = cached && !cached.closed && cached.state.room.roomCode === code && !['ENDED', 'ARCHIVED'].includes(cached.state.room.status)
    ? { kind: 'saved', session: local, name: cached.state.player.displayName } : null;
  if (fallback && navigator.onLine === false) return fallback;
  try {
    const { backend } = await import('../../services/backend');
    const info = await backend.peekRoomInfo(code);
    if (signal.aborted || !info || info.roomCode !== code) return { kind: 'room', info: null };
    const session = !restart && loadPlayerSession(info.roomId);
    if (session && !['ENDED', 'ARCHIVED'].includes(info.status)) {
      const state = await backend.getPlayerState(info.roomId, session.sessionToken, signal);
      if (!signal.aborted && state?.player.id === session.playerId && state.room.id === info.roomId && state.room.roomCode === code) {
        return { kind: 'saved', session, name: state.player.displayName };
      }
      if (!signal.aborted) clearPlayerSession(session);
    }
    return { kind: 'room', info };
  } catch (error) {
    if (fallback) return fallback;
    throw error;
  }
}

function pendingResume(code: string, roomId = sessionStorage.getItem(`resume-room:${code}`)) {
  if (!roomId) return null;
  const receipt = sessionStorage.getItem(`resume:${roomId}`);
  return receipt ? { roomId, receipt, name: sessionStorage.getItem(`resume-name:${roomId}`) || '玩家' } : null;
}

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const linkCode = searchParams.get('room')?.trim().toUpperCase();
  const location = useLocation();
  return <JoinForm key={`${location.key}:${linkCode}`} linkCode={linkCode} restartRoom={location.state?.restartRoom}/>;
}

function JoinForm({ linkCode, restartRoom }: { linkCode?: string; restartRoom?: string }) {
  const reading = useReading();
  const navigate = useNavigate();
  const [roomCode, setRoomCode] = useState(() => linkCode === undefined ? cleanRoomCode(draftField('room')) : isRoomCode(linkCode) ? linkCode : '');
  const [displayName, setDisplayName] = useState(() => limitPlayerName(draftField('name')));
  const [teamId, setTeamId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [roomError, setRoomError] = useState<string | undefined>(linkCode !== undefined && !roomCode ? roomCodeError : undefined);
  const [nameError, setNameError] = useState<string>();
  const [teamError, setTeamError] = useState<{ message: string; reveal: boolean }>();
  const nameInput = useImeInput({
    value: displayName, normalize: limitPlayerName,
    onChange: next => { setDisplayName(next); setNameError(undefined); },
  });
  const teamInput = useImeInput({
    value: newTeamName,
    onChange: next => { setNewTeamName(next); setTeamError(undefined); },
  });
  const teamPrompt = useRef<HTMLSpanElement>(null);
  const teamAlert = useRef<HTMLParagraphElement>(null);
  const [showPlayers, setShowPlayers] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [waiting, setWaiting] = useState(() => {
    try { return pendingResume(roomCode); } catch { return null; }
  });
  const [entry, setEntry] = useState<Entry>(() => {
    if (!linkCode && roomCode && restartRoom === roomCode) return { kind: 'restart' };
    if (!waiting && linkCode && roomCode && (loadPlayerSession() || indexedSession(roomCode))) return { kind: 'checking' };
    return { kind: 'join' };
  });
  const [cancel, setCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pending: busy, run } = useAction(failure => {
    const message = errorMessage(failure);
    if (message.includes('暱稱')) setNameError(message);
    else if (/隊名|小隊|隊伍/.test(message) && roomInfo?.teamRule !== 'HOST_RANDOM') setTeamError({ message, reveal: true });
    else if (/此場次已結束|房間代碼|已開賽/.test(message)) setRoomError(message);
    else setError(/[\u4e00-\u9fff]/.test(message) ? message : '連線失敗，請檢查網路後再試。');
  });

  useEffect(() => {
    draftField('room', roomCode);
    draftField('name', limitPlayerName(displayName));
  }, [roomCode, displayName]);

  useEffect(() => {
    applyTheme('campus');
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    if (entry.kind !== 'checking') return;
    const request = new AbortController();
    controller.current = request;
    void lookupRoom(roomCode, request.signal).then(result => {
      if (!request.signal.aborted) setEntry(result.kind === 'saved' ? result : { kind: 'join' });
    }).catch(() => {
      if (request.signal.aborted) return;
      setEntry({ kind: 'join' });
      setError('無法確認進度，請檢查連線後再試。');
    });
    return () => request.abort();
  }, [entry.kind, roomCode]);

  function changeRoom(code: string) {
    if (roomCode === code) return;
    controller.current?.abort();
    setRoomCode(code);
    setEntry({ kind: 'join' });
    setRoomError(undefined);
    if (displayName.trim()) setNameError(undefined);
    setTeamError(undefined);
    setError(null);
    setShowPlayers(false);
    setTeamId('');
    setNewTeamName('');
    setRoomInfo(null);
    applyTheme('campus');
  }

  useEffect(() => {
    if (!waiting) return;
    document.getElementById?.('resume-waiting')?.focus();
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(receipt: string, roomId: string) {
      try {
        const { backend } = await import('../../services/backend');
        if (!active) return;
        const result = await backend.checkResume(receipt, cancel);
        if (result.status !== 'pending') {
          sessionStorage.removeItem(`resume-room:${roomCode}`);
          sessionStorage.removeItem(`resume:${roomId}`);
          sessionStorage.removeItem(`resume-name:${roomId}`);
        }
        if (result.status === 'approved' && result.session.roomId === roomId) {
          enterGame(result.session);
          if (active) navigate('/play', { replace: true });
          return;
        }
        if (!active) return;
        if (result.status !== 'pending') {
          setWaiting(null);
          setCancel(false);
          setError(cancel ? null : result.status === 'expired' ? '申請已過期，請重新點選名字。' : '接續申請未核准，請找老師確認。');
          return;
        }
        setError(null);
      } catch {
        if (active) setError('暫時無法取得核准結果，正在重新連線。');
      }
      if (active) timer = setTimeout(() => poll(receipt, roomId), 2000);
    }
    timer = setTimeout(() => poll(waiting.receipt, waiting.roomId), 0);
    return () => { active = false; clearTimeout(timer); };
  }, [waiting, roomCode, cancel, navigate]);

  const handleScan = (text: string) => {
    const code = scannedRoomCode(text);
    if (code) navigate(`/?room=${code}`, { replace: true });
    else {
      changeRoom('');
      setRoomError(`這不是房間 QR Code。${roomCodeError}`);
    }
  };

  useEffect(() => {
    if (!teamError?.reveal) return;
    teamAlert.current?.focus({ preventScroll: true });
    teamAlert.current?.scrollIntoView({ block: 'center' });
  }, [teamError]);

  const handleJoin = (resume = false) => run(async () => {
    setError(null);
    const codeIssue = !roomCode ? '請輸入老師提供的房間代碼。' : !isRoomCode(roomCode) ? roomCodeError : undefined;
    const nameIssue = resume ? undefined : playerNameError(displayName);
    const teamIssue = resume ? undefined : teamChoiceError(roomInfo, teamId, newTeamName);
    setRoomError(codeIssue);
    setNameError(nameIssue);
    setTeamError(teamIssue ? { message: teamIssue, reveal: !codeIssue && !nameIssue } : undefined);
    if (codeIssue || nameIssue || teamIssue) return;

    controller.current?.abort();
    controller.current = new AbortController();
    const { signal } = controller.current;
    const result = await lookupRoom(roomCode, signal, !resume && entry.kind === 'restart');
    if (signal.aborted) return;
    if (result.kind === 'saved') {
      setEntry(result);
      return;
    }
    const { info } = result;
    if (!info) {
      setRoomInfo(null);
      setRoomError('找不到房間，請和老師確認房碼。');
      return;
    }
    setRoomInfo(info);
    applyTheme(info.themeId);
    if (info.status === 'ENDED' || info.status === 'ARCHIVED') {
      setRoomError('此場次已結束，請向老師索取新房間代碼。');
      return;
    }
    const existing = pendingResume(roomCode, info.roomId);
    if (existing) {
      setWaiting(existing);
      return;
    }
    if (resume || (info.status !== 'WAITING' && !info.allowLateJoin)) {
      setShowPlayers(true);
      return;
    }
    if (info.players.some(player => player.displayName.toLowerCase() === displayName.trim().toLowerCase())) {
      setShowPlayers(true);
      setNameError('暱稱已有人用。');
      return;
    }
    const selectionError = teamChoiceError(info, teamId, newTeamName);
    if (selectionError) {
      if (roomInfo) setTeamError({ message: selectionError, reveal: true });
      return;
    }
    const params = prepareJoin({ roomCode, displayName, teamId, newTeamName }, info);
    const { backend } = await import('../../services/backend');
    const joined = await backend.joinRoom(params);
    enterGame(joined);
    if (!signal.aborted) navigate('/play');
  });

  const requestResume = (playerId: string, name: string) => run(async () => {
    if (!roomInfo) return;
    setError(null);
    const { backend } = await import('../../services/backend');
    const receipt = await backend.requestResume(roomCode, playerId);
    sessionStorage.setItem(`resume-room:${roomCode}`, roomInfo.roomId);
    sessionStorage.setItem(`resume:${roomInfo.roomId}`, receipt);
    sessionStorage.setItem(`resume-name:${roomInfo.roomId}`, name);
    setWaiting({ receipt, name, roomId: roomInfo.roomId });
  });

  const canJoin = !roomInfo || roomInfo.status === 'WAITING' || (roomInfo.allowLateJoin && !['ENDED', 'ARCHIVED'].includes(roomInfo.status));
  const joining = canJoin && !showPlayers;
  const showForm = !waiting && (entry.kind === 'join' || entry.kind === 'restart');
  const nameAlert = nameError && <p className="entry-error" role="alert" id="name-error"><Reading>{nameError}</Reading></p>;
  const teamRequired = joining && roomInfo?.playMode === 'TEAM' && roomInfo.teamRule !== 'HOST_RANDOM';
  useEffect(() => {
    if (teamRequired) teamPrompt.current?.focus({ preventScroll: true });
  }, [teamRequired]);
  useEffect(() => {
    if (busy || waiting) return;
    const target = roomError ? 'room-error' : showPlayers ? 'resume-list' : nameError ? 'name-error'
      : teamRequired && !teamError ? 'team-prompt' : null;
    if (target) document.getElementById?.(target)?.scrollIntoView({ block: 'nearest' });
  }, [busy, waiting, roomError, nameError, teamError, showPlayers, teamRequired]);

  return (
    <div className="expedition-join" data-room={!!roomInfo || !!waiting}>
      <Suspense fallback={null}><GameBackdrop theme={roomInfo?.themeId ?? 'campus'} hero /></Suspense>
      <header className="join-tools">
        <SoundButton />
        <ZhuyinButton />
        <FullscreenButton />
        <button type="button" className="btn-outline" onClick={() => navigate('/host')}><GraduationCap size={21}/><Reading>老師後台</Reading></button>
      </header>
      <main className="join-world">
        <div className="campus-art">
          <div className="game-logo">
            <h1 aria-label="謎境校園">{'謎境校園'.split('').map(letter => <span key={letter}><Reading>{letter}</Reading></span>)}</h1>
            <div className="ribbon"><span><Reading>{roomInfo ? THEMES[roomInfo.themeId].name : '校園實境解謎冒險'}</Reading></span></div>
          </div>
          <img src={themeArt[roomInfo?.themeId ?? 'campus']} alt="" fetchPriority="high" />
          <WindRose />
        </div>
        <div className="join-sheet">
          <WindRose wax />
          <header className="join-intro">
            <h2 className="ornament-title"><Reading>{entry.kind === 'saved' ? '找到遊戲紀錄' : waiting || showPlayers ? '接續遊戲' : teamRequired ? '選擇小隊' : '加入遊戲'}</Reading></h2>
          </header>

          {entry.kind === 'checking' && <p role="status"><Reading>正在確認遊戲紀錄…</Reading></p>}
          {entry.kind === 'saved' && <section className="grid gap-3 text-center">
            <p className="wrap-anywhere"><Reading>房間 {roomCode} · </Reading><ReadingName>{entry.name}</ReadingName></p>
            <button type="button" className="btn-primary" onClick={() => {
              enterGame(entry.session);
              navigate('/play', { replace: true });
            }}><Reading>繼續遊戲</Reading><ArrowRight size={21}/></button>
            <button type="button" className="btn-outline" onClick={() => {
              draftField('name', '');
              navigate('/', { replace: true, state: { restartRoom: roomCode } });
            }}><Reading>重新開始</Reading></button>
          </section>}
          {showForm && <form noValidate onSubmit={event => { event.preventDefault(); if (joining) void handleJoin(); }}>
          <fieldset disabled={busy} className="join-form">
            {!roomInfo && <button type="button" className="btn-outline scan-button" onClick={() => setScannerOpen(true)}>
              <QrCode size={23} /><Reading>掃描房間 QR Code</Reading>
            </button>}
            <div className="join-field">
              <div className="code-heading">
                {roomInfo ? <>
                  <strong className="font-mono-code"><Ticket size={18} className="inline"/> {roomCode}</strong>
                  <span className="text-sm"><Reading>{roomInfo.status === 'WAITING' ? '候場中' : roomInfo.status === 'PLAYING' ? '進行中' : roomInfo.status === 'PAUSED' ? '已暫停' : '已結束'}</Reading></span>
                  <button type="button" onClick={() => changeRoom('')}><Reading>換房間</Reading></button>
                </> : <label htmlFor="room-code-input"><Ticket size={18}/><Reading>房間代碼</Reading> <small><Reading>6 碼</Reading></small></label>}
                {!roomInfo && isDemoMode && roomCode !== SEED_ROOM_CODE && (
                  <button type="button" title={`帶入示範房間 ${SEED_ROOM_CODE}（百年校史館之謎）`} onClick={() => changeRoom(SEED_ROOM_CODE)}>
                    <WandSparkles size={15}/><Reading>用示範碼</Reading>
                  </button>
                )}
              </div>
              {roomInfo ? <strong className="text-sm"><ReadingTitle>{roomInfo.title}</ReadingTitle></strong> : <CharacterSlotInput
                id="room-code-input"
                value={roomCode}
                onChange={changeRoom}
                filterInput={cleanRoomCode}
                describedBy={roomError ? 'room-error' : undefined}
                invalid={!!roomError}
                slotCount={6}
                uppercase
                required
              />}
              {roomError && <p className="entry-error" role="alert" id="room-error"><Reading>{roomError}</Reading></p>}
            </div>

            {showPlayers && nameAlert}
            {showPlayers && !!roomInfo?.players.length && (
              <details id="resume-list" className="returning-players" open>
                <summary><Users size={18}/><Reading>點自己的名字接續</Reading><ChevronDown size={18}/></summary>
                <div>{roomInfo.players.map(player => (
                  <button key={player.id} type="button" className="btn-outline"
                    onClick={() => requestResume(player.id, player.displayName)}><ReadingName>{player.displayName}</ReadingName></button>
                ))}</div>
              </details>
            )}
            {!canJoin && !roomError && <p role="status"><Reading>遊戲已開始，僅限原玩家接續。</Reading></p>}
            {showPlayers && !roomError && roomInfo && !roomInfo.players.length && <p role="status"><Reading>無人可接續，請確認房碼。</Reading></p>}
            {showPlayers && canJoin && <button type="button" className="entry-link" onClick={() => {
              setShowPlayers(false);
              setError(null);
            }}><Reading>{nameError ? '換個暱稱加入' : '第一次加入'}</Reading></button>}
            {joining && <>
            <div className="join-field">
              <label htmlFor="player-name">
                <UserRound size={17}/><Reading>冒險暱稱</Reading> <small><Reading>接續免填</Reading></small>
                <span id="name-count" className="entry-hint ml-auto"><Reading>{Array.from(displayName).length} / {playerNameLimit} 字</Reading></span>
              </label>
              <input
                id="player-name"
                required
                type="text"
                className="field-input"
                placeholder={reading ? undefined : '例如：圖書偵探小陳'}
                {...nameInput.editing}
                aria-invalid={!!nameError}
                aria-describedby={nameError ? 'name-error name-count' : 'name-count'}
              />
              {nameAlert}
            </div>

            {teamRequired && (
              <div className="flex flex-col gap-2" role="group" aria-labelledby="team-prompt" aria-describedby={teamError ? 'team-error' : undefined}>
                <span id="team-prompt" ref={teamPrompt} tabIndex={-1} className="font-semibold inline-flex items-center gap-1.5">
                  <Users size={16} />
                  <Reading>{roomInfo.teamRule === 'PLAYER_CREATE' ? '選擇或建立小隊' : '和隊友選同一隊'}</Reading>
                </span>
                {teamError && <p id="team-error" ref={teamAlert} tabIndex={-1} className="entry-error" role="alert"><Reading>{teamError.message}</Reading></p>}
                <p className="entry-hint"><Reading>全隊共用進度和分數。</Reading></p>
                <div className="team-options flex flex-wrap gap-2">
                  {roomInfo.teams.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTeamId(t.id);
                        setNewTeamName('');
                        setTeamError(undefined);
                      }}
                      aria-pressed={teamId === t.id && !newTeamName}
                      className={`px-3 py-2 text-sm rounded-[var(--radius-sm)] border cursor-pointer ${
                        teamId === t.id && !newTeamName
                          ? 'bg-[var(--secondary)] text-[var(--secondary-ink)] border-[var(--secondary)] font-semibold'
                          : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
                      }`}
                    >
                      <ReadingName>{t.name}</ReadingName><Reading>（{t.memberCount}人）</Reading>
                    </button>
                  ))}
                </div>
                {roomInfo.teamRule === 'PLAYER_CREATE' && <>
                  {reading && <label htmlFor="new-team"><Reading>或輸入新隊名</Reading></label>}
                  <input
                    id="new-team"
                    type="text"
                    className="field-input mt-1"
                    aria-label="建立新小隊的隊名"
                    placeholder={reading ? undefined : '或輸入新隊名'}
                    {...teamInput.editing}
                  />
                </>}
              </div>
            )}

            </>}
            {error && (
              <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="alert">
                <Reading>{error}</Reading>
              </p>
            )}

            {joining && (
              <button type="submit" className="btn-primary enter-button" aria-busy={busy}>
                <Reading>{busy ? '處理中…' : '進入大廳'}</Reading>
                <ArrowRight size={21}/>
              </button>
            )}
            {joining && <div className="join-resume">
              <button type="button" className="entry-link" onClick={() => handleJoin(true)}><Reading>用房碼找回進度</Reading></button>
            </div>}
          </fieldset>
          </form>}

          {waiting && <section id="resume-waiting" className="returning-players" role="status" tabIndex={-1}>
            <h3><ReadingName>{waiting.name}</ReadingName><Reading>，正在等待主持人核准接續</Reading></h3>
            <p><Reading>房間 {roomCode} · 限時 5 分鐘，請勿離開。</Reading></p>
            {error && <p role="alert" className="text-[var(--danger)]"><Reading>{error}</Reading></p>}
            <button type="button" disabled={cancel} className="btn-outline w-full" onClick={() => setCancel(true)}>
              <Reading>{cancel ? '取消中…' : '選錯了，取消申請'}</Reading>
            </button>
          </section>}
          {showForm && !roomInfo && <div className="join-manual"><PlayerManualButton /></div>}
        </div>
      </main>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleScan}
        title="掃描房間 QR Code"
        manualHint="房間網址或 6 碼房碼"
      />

    </div>
  );
}
