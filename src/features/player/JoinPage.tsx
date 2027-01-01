import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, QrCode, Users, Shield, UserRound, Ticket, WandSparkles } from 'lucide-react';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import { themeArt, THEMES } from '../../themes/themes';
import { isDemoMode } from '../../services/backendConfig';
import { isRoomCode, prepareJoin, roomCodeError, scannedRoomCode, type RoomInfo } from '../../lib/joinForm';
import { SEED_ROOM_CODE } from '../../data/demoRoom';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from './playerSession';
import { applyTheme } from '../../themes/themes';
import { errorMessage, useAction } from '../../lib/useAction';

export function JoinPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [roomCode, setRoomCode] = useState((searchParams.get('room') || '').trim().toUpperCase());
  const [displayName, setDisplayName] = useState('');
  const [teamId, setTeamId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [retry, setRetry] = useState(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [waiting, setWaiting] = useState<{ receipt: string; name: string } | null>(null);
  const [cancel, setCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pending: busy, run } = useAction(failure => setError(errorMessage(failure)));

  useEffect(() => {
    setRoomCode((searchParams.get('room') || '').trim().toUpperCase());
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setWaiting(null);
    setCancel(false);
    applyTheme('campus');
    setTeamId('');
    setNewTeamName('');
    setRoomInfo(null);
    const valid = isRoomCode(roomCode);
    setChecking(valid);
    setError(!valid && roomCode.length >= 6 ? roomCodeError : null);
    if (valid) {
      import('../../services/backend')
        .then(async ({ backend }) => {
          if (!active) return;
          const cachedRoom = localStorage.getItem(`expedition:room:${roomCode}`);
          const cached = cachedRoom && loadPlayerSession(cachedRoom);
          if (cached && (await import('../../services/offlineGame')).restoreGame(cached)?.state.room.roomCode === roomCode) {
            if (!active) return;
            savePlayerSession(cached);
            navigate('/play', { replace: true });
            return;
          }
          const info = await backend.peekRoomInfo(roomCode);
          if (!active) return;
          if (!info || info.roomCode !== roomCode) throw new Error('找不到此房間，請確認房間代碼。');
          const session = loadPlayerSession(info.roomId);
          if (session) {
            const state = await backend.getPlayerState(info.roomId, session.sessionToken, controller.signal);
            if (!active) return;
            if (state?.player.id === session.playerId && state.room.roomCode === roomCode) {
              savePlayerSession(session);
              navigate('/play', { replace: true });
              return;
            }
            clearPlayerSession(session);
          }
          const receipt = sessionStorage.getItem(`resume:${info.roomId}`);
          if (receipt) setWaiting({ receipt, name: sessionStorage.getItem(`resume-name:${info.roomId}`) || '玩家' });
          setRoomInfo(info);
          applyTheme(info.themeId);
          if (info.teams.length > 0 && info.teamRule !== 'HOST_RANDOM') setTeamId(info.teams[0].id);
        })
        .catch(error => { if (active) setError(errorMessage(error)); })
        .finally(() => { if (active) setChecking(false); });
    }
    return () => { active = false; controller.abort(); };
  }, [roomCode, retry, navigate]);

  useEffect(() => {
    if (!waiting || !roomInfo) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(receipt: string, roomId: string) {
      try {
        const { backend } = await import('../../services/backend');
        if (!active) return;
        const result = await backend.checkResume(receipt, cancel);
        if (result.status === 'approved' && result.session.roomId === roomId) {
          savePlayerSession(result.session);
          sessionStorage.removeItem(`resume:${roomId}`);
          sessionStorage.removeItem(`resume-name:${roomId}`);
          if (active) navigate('/play', { replace: true });
          return;
        }
        if (!active) return;
        if (result.status !== 'pending') {
          sessionStorage.removeItem(`resume:${roomId}`);
          sessionStorage.removeItem(`resume-name:${roomId}`);
          setWaiting(null);
          setCancel(false);
          setError(cancel ? null : result.status === 'expired' ? '申請已過期，請重新點選名字。' : '主持人未核准，請先找主持人確認。');
          return;
        }
        setError(null);
      } catch {
        if (active) setError('暫時無法取得核准結果，正在重新連線。');
      }
      if (active) timer = setTimeout(() => poll(receipt, roomId), 2000);
    }
    timer = setTimeout(() => poll(waiting.receipt, roomInfo.roomId), 0);
    return () => { active = false; clearTimeout(timer); };
  }, [waiting, roomInfo, cancel, navigate]);

  const handleScan = (text: string) => {
    const code = scannedRoomCode(text);
    if (code) { setRoomCode(code); setRetry(value => value + 1); }
    else setError(`QR Code 無效。${roomCodeError}`);
  };

  const handleJoin = () => run(async () => {
    setError(null);
    const params = prepareJoin({ roomCode, displayName, teamId, newTeamName }, roomInfo);
    const { backend } = await import('../../services/backend');
    savePlayerSession(await backend.joinRoom(params));
    navigate('/play');
  });

  const requestResume = (playerId: string, name: string) => run(async () => {
    if (!roomInfo) return;
    setError(null);
    const { backend } = await import('../../services/backend');
    const receipt = await backend.requestResume(roomCode, playerId);
    sessionStorage.setItem(`resume:${roomInfo.roomId}`, receipt);
    sessionStorage.setItem(`resume-name:${roomInfo.roomId}`, name);
    setWaiting({ receipt, name });
  });

  const closed = roomInfo && (roomInfo.status === 'ENDED' || roomInfo.status === 'ARCHIVED');
  const canJoin = !roomInfo || (!closed && (roomInfo.status === 'WAITING' || roomInfo.allowLateJoin));
  const saved = loadPlayerSession();

  return (
    <div className="expedition-join">
      <header className="join-tools">
        <SoundButton />
        <button type="button" className="btn-outline" onClick={() => navigate('/host')}><Shield size={18}/>主持人登入</button>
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
          <h2 className="ornament-title">加入冒險</h2>
          {saved && !roomCode && (
            <div className="surface-muted px-4 py-3 flex items-center justify-between gap-3 border border-[var(--border)]">
              <span className="text-sm font-medium">偵測到進行中的遊戲進度</span>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary text-sm min-h-[38px] px-3" onClick={() => navigate('/play')}>
                  回到遊戲
                </button>
              </div>
            </div>
          )}

          <fieldset disabled={busy || !!waiting} className="join-form">
            <button type="button" className="btn-secondary scan-button" onClick={() => setScannerOpen(true)}>
              <QrCode size={23} />掃描 QR Code 加入
            </button>
            <div className="join-divider">或手動輸入</div>
            <div className="code-heading">
              <label htmlFor="room-code-input"><Ticket size={18}/>房間代碼 <small>6 碼</small></label>
              {isDemoMode && roomCode !== SEED_ROOM_CODE && (
                <button type="button" title={`帶入示範房間 ${SEED_ROOM_CODE}（百年校史館之謎）`} onClick={() => setRoomCode(SEED_ROOM_CODE)}>
                  <WandSparkles size={15}/>填入示範房碼
                </button>
              )}
            </div>
            <CharacterSlotInput
              id="room-code-input"
              label="房間代碼"
              value={roomCode}
              onChange={setRoomCode}
              preserveOverflow
              slotCount={6}
              uppercase
            />

            {roomInfo && (
              <div className="surface-muted px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm border border-[var(--border)]">
                <span className="font-semibold">{roomInfo.title}</span>
                <span className="text-xs px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface)] text-[var(--ink-muted)] shrink-0">
                  {roomInfo.status === 'WAITING' ? '候場中' : roomInfo.status === 'PLAYING' ? '進行中' : roomInfo.status === 'PAUSED' ? '已暫停' : '已結束'}
                </span>
              </div>
            )}

            {!waiting && !!roomInfo?.players.length && (
              <section className="returning-players">
                <h3><Users size={18}/>已加入過？點自己的名字接續</h3>
                <p>換手機或找不到進度時，請主持人核准後就能接著玩。</p>
                <div>{roomInfo.players.map(player => (
                  <button key={player.id} type="button" className="btn-outline"
                    onClick={() => requestResume(player.id, player.displayName)}>{player.displayName}</button>
                ))}</div>
              </section>
            )}
            {!waiting && !canJoin && <p role="status">{closed ? '此場次已結束。' : '遊戲已開始，僅限原玩家接續。'}</p>}
            {!waiting && canJoin && <>
            {!!roomInfo?.players.length && <div className="join-divider">第一次加入</div>}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="player-name" className="text-sm font-medium text-[var(--ink-muted)]">
                <UserRound size={17}/>冒險暱稱 <small>必填，最多 20 字</small>
              </label>
              <input
                id="player-name"
                required
                type="text"
                className="field-input"
                placeholder="例如：圖書偵探小陳"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            {roomInfo?.playMode === 'TEAM' && roomInfo.teamRule !== 'HOST_RANDOM' && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-[var(--ink-muted)] inline-flex items-center gap-1.5">
                  <Users size={16} />
                  選擇小隊
                </span>
                <div className="flex flex-wrap gap-2">
                  {roomInfo.teams.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTeamId(t.id);
                        setNewTeamName('');
                      }}
                      className={`px-3 py-2 text-sm rounded-[var(--radius-sm)] border cursor-pointer min-h-[40px] ${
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
                    placeholder="或輸入新隊名自行建立小隊"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                  />
                )}
              </div>
            )}

            </>}
            {error && (
              <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="alert">
                {error}
              </p>
            )}

            {isRoomCode(roomCode) && !checking && !roomInfo ? (
              <button type="button" className="btn-secondary w-full text-base" onClick={() => setRetry(value => value + 1)}>
                重新查詢房間
              </button>
            ) : !waiting && canJoin && (
              <button type="button" className="btn-primary enter-button" disabled={busy || checking} onClick={handleJoin}>
                {checking ? '確認房間中…' : busy ? '加入中...' : '進入大廳'}
                <ArrowRight size={21}/>
              </button>
            )}
          </fieldset>

          {waiting && <section className="returning-players" role="status">
            <h3>{waiting.name}，已送出接續申請</h3>
            <p>請讓主持人確認是你。核准後會自動回到遊戲，申請 5 分鐘內有效。</p>
            <button type="button" disabled={cancel} className="btn-outline w-full" onClick={() => setCancel(true)}>
              {cancel ? '取消中…' : '選錯了，取消申請'}
            </button>
          </section>}
        </div>
      </main>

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
