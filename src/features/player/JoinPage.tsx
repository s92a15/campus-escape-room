import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, QrCode, Users, GraduationCap, UserRound, Ticket, WandSparkles } from 'lucide-react';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import { SampleScript } from '../../components/ui/SampleScript';
import { applyTheme, themeArt, THEMES } from '../../themes/themes';
import { isDemoMode } from '../../services/backendConfig';
import {
  cleanRoomCode, isRoomCode, limitPlayerName, playerNameError, playerNameLimit, prepareJoin,
  roomCodeError, scannedRoomCode, teamChoiceError, type RoomInfo,
} from '../../lib/joinForm';
import { SEED_ROOM_CODE } from '../../data/demoRoom';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from './playerSession';
import { useKeyboardInset } from './useKeyboardInset';
import { errorMessage, useAction } from '../../lib/useAction';
import type { PlayerSession } from '../../types/domain';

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

async function cachedPlayer(code: string) {
  const roomId = localStorage.getItem(`expedition:room:${code}`);
  const session = roomId && loadPlayerSession(roomId);
  if (session && (await import('../../services/offlineGame')).restoreGame(session)?.state.room.roomCode === code) return session;
}

function pendingResume(code: string, roomId = sessionStorage.getItem(`resume-room:${code}`)) {
  if (!roomId) return null;
  const receipt = sessionStorage.getItem(`resume:${roomId}`);
  return receipt ? { roomId, receipt, name: sessionStorage.getItem(`resume-name:${roomId}`) || '玩家' } : null;
}

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const linkCode = searchParams.get('room')?.trim().toUpperCase();
  return <JoinForm key={linkCode} linkCode={linkCode}/>;
}

function JoinForm({ linkCode }: { linkCode?: string }) {
  const navigate = useNavigate();
  const keyboardInset = useKeyboardInset();
  const [roomCode, setRoomCode] = useState(() => linkCode === undefined ? cleanRoomCode(draftField('room')) : isRoomCode(linkCode) ? linkCode : '');
  const [displayName, setDisplayName] = useState(() => limitPlayerName(draftField('name')));
  const [teamId, setTeamId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [roomError, setRoomError] = useState<string | undefined>(linkCode !== undefined && !roomCode ? roomCodeError : undefined);
  const [nameError, setNameError] = useState<string>();
  const [teamError, setTeamError] = useState<string>();
  const [showPlayers, setShowPlayers] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [waiting, setWaiting] = useState(() => {
    try { return pendingResume(roomCode); } catch { return null; }
  });
  const [cancel, setCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pending: busy, run } = useAction(failure => {
    const message = errorMessage(failure);
    if (message.includes('暱稱')) setNameError(message);
    else if (/隊名|小隊|隊伍/.test(message) && roomInfo?.teamRule !== 'HOST_RANDOM') setTeamError(message);
    else if (/此場次已結束|房間代碼|已開賽/.test(message)) setRoomError(message);
    else setError(/[\u4e00-\u9fff]/.test(message) ? message : '連線失敗，請檢查網路後再試。');
  });

  useEffect(() => {
    draftField('room', roomCode);
    draftField('name', limitPlayerName(displayName));
  }, [roomCode, displayName]);

  useEffect(() => {
    applyTheme('campus');
    const current = new AbortController();
    controller.current = current;
    if (linkCode && isRoomCode(linkCode)) {
      void cachedPlayer(linkCode).then(session => {
        if (!session || current.signal.aborted) return;
        enterGame(session);
        navigate('/play', { replace: true });
      }).catch(() => setError('無法讀取本機進度，請確認瀏覽器允許儲存資料。'));
    }
    return () => controller.current?.abort();
  }, [linkCode, navigate]);

  function changeRoom(code: string) {
    if (roomCode === code) return;
    controller.current?.abort();
    setRoomCode(code);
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
    changeRoom(code ?? '');
    if (!code) setRoomError(`這不是房間 QR Code。${roomCodeError}`);
  };

  const handleJoin = (resume = false) => run(async () => {
    setError(null);
    const codeIssue = !roomCode ? '請輸入老師提供的房間代碼。' : !isRoomCode(roomCode) ? roomCodeError : undefined;
    const nameIssue = resume ? undefined : playerNameError(displayName);
    const teamIssue = resume ? undefined : teamChoiceError(roomInfo, teamId, newTeamName);
    setRoomError(codeIssue);
    setNameError(nameIssue);
    setTeamError(teamIssue);
    if (codeIssue || nameIssue || teamIssue) return;

    controller.current?.abort();
    controller.current = new AbortController();
    const { signal } = controller.current;
    const cached = await cachedPlayer(roomCode);
    if (signal.aborted) return;
    if (cached) {
      enterGame(cached);
      navigate('/play', { replace: true });
      return;
    }
    const { backend } = await import('../../services/backend');
    const info = await backend.peekRoomInfo(roomCode);
    if (signal.aborted) return;
    if (!info || info.roomCode !== roomCode) {
      setRoomInfo(null);
      setRoomError('沒有對應的房間。請核對代碼，或問老師是否尚未開房。');
      return;
    }
    const session = loadPlayerSession(info.roomId);
    if (session) {
      const state = await backend.getPlayerState(info.roomId, session.sessionToken, signal);
      if (signal.aborted) return;
      if (state?.player.id === session.playerId && state.room.roomCode === roomCode) {
        enterGame(session);
        navigate('/play', { replace: true });
        return;
      }
      clearPlayerSession(session);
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
      setNameError('此暱稱已有人使用。若是你，請展開上方名單接續，或換一個暱稱。');
      return;
    }
    if (!roomInfo && info.playMode === 'TEAM' && info.teamRule !== 'HOST_RANDOM') return;
    const params = prepareJoin({ roomCode, displayName, teamId, newTeamName }, info);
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
  const teamRequired = canJoin && roomInfo?.playMode === 'TEAM' && roomInfo.teamRule !== 'HOST_RANDOM';
  useEffect(() => {
    if (busy || waiting) return;
    const target = roomError ? 'room-error' : nameError ? 'name-error' : teamError ? 'team-error'
      : showPlayers ? 'resume-list' : teamRequired ? 'team-prompt' : null;
    if (target) document.getElementById?.(target)?.scrollIntoView({ block: 'nearest' });
  }, [busy, waiting, roomError, nameError, teamError, showPlayers, teamRequired]);
  const saved = loadPlayerSession();

  return (
    <div className="expedition-join">
      <header className="join-tools">
        <SoundButton />
        <button type="button" className="btn-outline" onClick={() => navigate('/host')}><GraduationCap size={21}/>我是老師・設計劇本</button>
      </header>
      <main className="join-world">
        <div className="campus-art">
          <div className="game-logo">
            <h1 aria-label="謎境校園">{'謎境校園'.split('').map(letter => <span key={letter}>{letter}</span>)}</h1>
            <div className="ribbon"><span>{roomInfo ? THEMES[roomInfo.themeId].name : '校園實境解謎冒險'}</span></div>
          </div>
          <img src={themeArt[roomInfo?.themeId ?? 'campus']} alt="" fetchPriority="high" />
          <WindRose />
        </div>
        <div className="join-sheet">
          <WindRose wax />
          <header className="join-intro">
            <h2 className="ornament-title">我是玩家</h2>
            <p>跟著線索走訪校園，解開謎題、收集徽章。</p>
            <p>老師開房後，會給你 QR Code 或 6 碼房間代碼。</p>
          </header>
          {saved && !waiting && (
            <div className="surface-muted px-4 py-3 flex items-center justify-between gap-3 border border-[var(--border)]">
              <span className="text-sm font-medium">偵測到進行中的遊戲進度</span>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary text-sm px-3" onClick={() => navigate('/play')}>
                  回到遊戲
                </button>
              </div>
            </div>
          )}

          {!waiting && <form noValidate onSubmit={event => { event.preventDefault(); void handleJoin(); }}>
          <fieldset disabled={busy} className="join-form">
            <button type="button" className="btn-secondary scan-button" onClick={() => setScannerOpen(true)}>
              <QrCode size={23} />掃描 QR Code 填入房碼
            </button>
            <div className="join-divider">或手動輸入</div>
            <div className="join-field">
              <div className="code-heading">
                <label htmlFor="room-code-input"><Ticket size={18}/>房間代碼 <small>必填・6 碼英數字</small></label>
                {isDemoMode && roomCode !== SEED_ROOM_CODE && (
                  <button type="button" title={`帶入示範房間 ${SEED_ROOM_CODE}（百年校史館之謎）`} onClick={() => changeRoom(SEED_ROOM_CODE)}>
                    <WandSparkles size={15}/>用示範碼
                  </button>
                )}
              </div>
              <CharacterSlotInput
                id="room-code-input"
                value={roomCode}
                onChange={changeRoom}
                filterInput={cleanRoomCode}
                describedBy={roomError ? 'room-error room-hint' : 'room-hint'}
                invalid={!!roomError}
                slotCount={6}
                uppercase
                required
              />
              {roomError && <p className="entry-error" role="alert" id="room-error">{roomError}</p>}
              <p id="room-hint" className="entry-hint">不分大小寫。請分清字母 O、I 和數字 0、1。</p>
            </div>

            {roomInfo && (
              <div className="surface-muted px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm border border-[var(--border)]">
                <span className="font-semibold">{roomInfo.title}</span>
                <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface)] text-[var(--ink-muted)] shrink-0">
                  {roomInfo.status === 'WAITING' ? '候場中' : roomInfo.status === 'PLAYING' ? '進行中' : roomInfo.status === 'PAUSED' ? '已暫停' : '已結束'}
                </span>
              </div>
            )}

            {showPlayers && !!roomInfo?.players.length && (
              <details id="resume-list" className="returning-players" open={!canJoin}>
                <summary><Users size={18}/>已加入過？點自己的名字接續<ChevronDown size={18}/></summary>
                <p>換手機或找不到進度時，請老師核准後就能接著玩。</p>
                <div>{roomInfo.players.map(player => (
                  <button key={player.id} type="button" className="btn-outline"
                    onClick={() => requestResume(player.id, player.displayName)}>{player.displayName}</button>
                ))}</div>
              </details>
            )}
            {!canJoin && !roomError && <p role="status">遊戲已開始，僅限原玩家接續。</p>}
            {showPlayers && !roomError && roomInfo && !roomInfo.players.length && <p role="status">這個房間還沒有可接續的玩家，請確認房碼。</p>}
            {canJoin && <>
            {showPlayers && !!roomInfo?.players.length && <div className="join-divider">第一次加入</div>}
            <div className="join-field">
              <label htmlFor="player-name">
                <UserRound size={17}/>冒險暱稱 <small>必填</small>
                <span id="name-count" className="entry-hint ml-auto">{Array.from(displayName).length} / {playerNameLimit} 字</span>
              </label>
              <input
                id="player-name"
                required
                type="text"
                className="field-input"
                placeholder="例如：圖書偵探小陳"
                value={displayName}
                aria-invalid={!!nameError}
                aria-describedby={nameError ? 'name-error name-count' : 'name-count'}
                onChange={event => {
                  const value = event.target.value;
                  const composing = 'isComposing' in event.nativeEvent && event.nativeEvent.isComposing;
                  setDisplayName(composing ? value : limitPlayerName(value));
                  setNameError(undefined);
                }}
                onCompositionEnd={event => setDisplayName(limitPlayerName(event.currentTarget.value))}
              />
              {nameError && <p className="entry-error" role="alert" id="name-error">{nameError}</p>}
            </div>

            {teamRequired && (
              <div className="flex flex-col gap-2">
                <span id="team-prompt" role="status" className="font-semibold inline-flex items-center gap-1.5">
                  <Users size={16} />
                  {roomInfo.teamRule === 'PLAYER_CREATE' ? '選擇或建立小隊，再進入大廳' : '選擇小隊，再進入大廳'}
                </span>
                <p className="entry-hint">請和隊友選同一隊，關卡進度、提示扣分與得分會全隊共用。</p>
                <div className="flex flex-wrap gap-2">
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
                      {t.name}（{t.memberCount}人）
                    </button>
                  ))}
                </div>
                {roomInfo.teamRule === 'PLAYER_CREATE' && (
                  <input
                    type="text"
                    className="field-input mt-1"
                    aria-label="建立新小隊的隊名"
                    placeholder="或輸入新隊名自行建立小隊"
                    value={newTeamName}
                    onChange={event => { setNewTeamName(event.target.value); setTeamError(undefined); }}
                  />
                )}
                {teamError && <p id="team-error" className="entry-error" role="alert">{teamError}</p>}
              </div>
            )}

            </>}
            {error && (
              <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="alert">
                {error}
              </p>
            )}

            {canJoin && (
              <div className="join-submit" style={{ bottom: keyboardInset }}>
                <button type="submit" className="btn-primary enter-button" aria-busy={busy}>
                  {busy ? '處理中…' : '進入大廳'}
                  <ArrowRight size={21}/>
                </button>
              </div>
            )}
            {!showPlayers && canJoin && <button type="button" className="entry-link" onClick={() => handleJoin(true)}>
              換裝置了？用房碼找回進度
            </button>}
          </fieldset>
          </form>}

          {waiting && <section id="resume-waiting" className="returning-players" role="status" tabIndex={-1}>
            <h3>{waiting.name}，正在等待主持人核准接續</h3>
            <p>房間 {roomCode} · 請向主持人確認身分，留在此頁，核准後會自動回到遊戲。申請 5 分鐘內有效。</p>
            {error && <p role="alert" className="text-[var(--danger)]">{error}</p>}
            <button type="button" disabled={cancel} className="btn-outline w-full" onClick={() => setCancel(true)}>
              {cancel ? '取消中…' : '選錯了，取消申請'}
            </button>
          </section>}
          {!waiting && <div className="join-sample">沒有代碼？<SampleScript /></div>}
        </div>
      </main>

      <footer className="join-help">
        <details>
          <summary>第一次玩？玩法與常見問題</summary>
          <h3>怎麼開始？</h3>
          <p>掃描老師的 QR Code 或輸入房碼，取個暱稱進入大廳。組隊場次請依畫面選隊，等老師開始遊戲。</p>
          <h3>到哪裡解題？</h3>
          <p>在地圖選關，跟著線索找到地點。依提示確認抵達後答題，過關就能收集徽章。</p>
          <h3>沒有房碼，或房碼不能用？</h3>
          <p>請老師確認已開房並提供本場代碼。已結束的場次不能再加入，不用註冊也能先看範例劇本。</p>
        </details>
        <button type="button" className="entry-link" onClick={() => navigate('/host')}>
          <GraduationCap size={20}/>我是老師，登入或註冊
        </button>
      </footer>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleScan}
        title="掃描房間 QR Code"
        manualHint={`可貼上房間網址或 6 碼代碼（範例：${SEED_ROOM_CODE}）。`}
      />

    </div>
  );
}
