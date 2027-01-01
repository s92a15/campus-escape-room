import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, KeyRound, QrCode, Users, Shield, UserRound, IdCard, Ticket, WandSparkles } from 'lucide-react';
import { SoundButton, WindRose } from '../../components/ui/Adventure';
import campus from '../../art/campus.svg';
import { isDemoMode } from '../../services/backendConfig';
import { isRoomCode, prepareJoin, roomCodeError, scannedRoomCode, type RoomInfo } from '../../lib/joinForm';
import { SEED_ROOM_CODE } from '../../data/demoRoom';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { applyTheme } from '../../themes/themes';
import { errorMessage, useAction } from '../../lib/useAction';

const PLAYER_SESSION_KEY = 'campus_escape_player_session';

export function savePlayerSession(s: { roomId: string; playerId: string; sessionToken: string }) {
  localStorage.setItem(PLAYER_SESSION_KEY, JSON.stringify(s));
}

export function loadPlayerSession(): { roomId: string; playerId: string; sessionToken: string } | null {
  try {
    const raw = localStorage.getItem(PLAYER_SESSION_KEY);
    return raw ? (JSON.parse(raw) as { roomId: string; playerId: string; sessionToken: string }) : null;
  } catch {
    return null;
  }
}

export function clearPlayerSession() {
  localStorage.removeItem(PLAYER_SESSION_KEY);
}

export function JoinPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [roomCode, setRoomCode] = useState((searchParams.get('room') || '').trim().toUpperCase());
  const [displayName, setDisplayName] = useState('');
  const [studentMeta, setStudentMeta] = useState('');
  const [teamId, setTeamId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [retry, setRetry] = useState(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverRoomCode, setRecoverRoomCode] = useState('');
  const [recoverCode, setRecoverCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { pending: busy, run } = useAction(failure => setError(errorMessage(failure)));

  useEffect(() => {
    applyTheme('campus');
  }, []);

  useEffect(() => {
    let active = true;
    setTeamId('');
    setNewTeamName('');
    setRoomInfo(null);
    const valid = isRoomCode(roomCode);
    setChecking(valid);
    setError(!valid && roomCode.length >= 6 ? roomCodeError : null);
    if (valid) {
      import('../../services/backend')
        .then(({ backend }) => active ? backend.peekRoomInfo(roomCode) : null)
        .then((info) => {
          if (!active) return;
          if (!info || info.roomCode !== roomCode) throw new Error('找不到此房間，請確認房間代碼。');
          setRoomInfo(info);
          applyTheme(info.themeId);
          if (info.teams.length > 0 && info.teamRule !== 'HOST_RANDOM') setTeamId(info.teams[0].id);
        })
        .catch(error => { if (active) setError(errorMessage(error)); })
        .finally(() => { if (active) setChecking(false); });
    }
    return () => { active = false; };
  }, [roomCode, retry]);

  const handleScan = (text: string) => {
    const code = scannedRoomCode(text);
    if (code) setRoomCode(code);
    else setError(`QR Code 無效。${roomCodeError}`);
  };

  const handleJoin = () => run(async () => {
    setError(null);
    const params = prepareJoin({ roomCode, displayName, studentMeta, teamId, newTeamName }, roomInfo);
    const { backend } = await import('../../services/backend');
    savePlayerSession(await backend.joinRoom(params));
    navigate('/play');
  });

  const handleRecover = () => run(async () => {
    setError(null);
    if (!isRoomCode(recoverRoomCode) || !isRoomCode(recoverCode)) {
      throw new Error('請輸入 6 碼英數房碼與 6 碼英數重連碼。');
    }
    const { backend } = await import('../../services/backend');
    savePlayerSession(await backend.recoverSession(recoverRoomCode, recoverCode));
    setRecoverOpen(false);
    navigate('/play');
  });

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
            <div className="ribbon"><span>校園實境解謎冒險</span></div>
          </div>
          <img src={campus} alt="" fetchPriority="high" />
          <WindRose />
        </div>
        <div className="join-sheet">
          <WindRose wax />
          <h2 className="ornament-title">加入冒險</h2>
          {saved && (
            <div className="surface-muted px-4 py-3 flex items-center justify-between gap-3 border border-[var(--border)]">
              <span className="text-sm font-medium">偵測到進行中的遊戲進度</span>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary text-sm min-h-[38px] px-3" onClick={() => navigate('/play')}>
                  回到遊戲
                </button>
              </div>
            </div>
          )}

          <fieldset disabled={busy} className="join-form">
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

            <div className="flex flex-col gap-1.5">
              <label htmlFor="player-meta" className="text-sm font-medium text-[var(--ink-muted)]">
                <IdCard size={18}/>班級座號 <small>{roomInfo?.requireClassSeat ? '必填' : '選填'}</small>
              </label>
              <input
                id="player-meta"
                required={roomInfo?.requireClassSeat}
                type="text"
                className="field-input"
                placeholder="例如：602-15"
                value={studentMeta}
                onChange={(e) => setStudentMeta(e.target.value)}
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

            {error && (
              <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="alert">
                {error}
              </p>
            )}

            {isRoomCode(roomCode) && !checking && !roomInfo ? (
              <button type="button" className="btn-secondary w-full text-base" onClick={() => setRetry(value => value + 1)}>
                重新查詢房間
              </button>
            ) : (
              <button type="button" className="btn-primary enter-button" disabled={busy || checking} onClick={handleJoin}>
                {checking ? '確認房間中…' : busy ? '加入中...' : '進入大廳'}
                <ArrowRight size={21}/>
              </button>
            )}
          </fieldset>

          <button
            type="button"
            className="recover-button"
            disabled={busy}
            onClick={() => {
              setRecoverRoomCode(roomCode);
              setError(null);
              setRecoverOpen(true);
            }}
          >
            <KeyRound size={15} />
            斷線了？使用重連碼接續進度
          </button>
        </div>
      </main>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleScan}
        title="掃描房間 QR Code"
        manualHint={`可貼上房間網址或 6 碼代碼（範例：${SEED_ROOM_CODE}）。`}
      />

      <ModalDialog open={recoverOpen} onClose={() => setRecoverOpen(false)} title="使用重連碼接續進度">
        <div className="flex flex-col gap-5">
          <p className="text-sm text-[var(--ink-muted)]">
            若更換手機、清除快取或誤用無痕視窗，請向主持人索取一次性 6 碼重連碼。
          </p>
          <CharacterSlotInput
            id="recover-room-code"
            label="房間代碼"
            value={recoverRoomCode}
            onChange={setRecoverRoomCode}
            preserveOverflow
            slotCount={6}
            uppercase
          />
          <CharacterSlotInput
            id="recover-code"
            label="一次性重連碼"
            value={recoverCode}
            onChange={setRecoverCode}
            preserveOverflow
            slotCount={6}
            uppercase
          />
          {error && (
            <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]">
              {error}
            </p>
          )}
          <button type="button" className="btn-primary w-full" disabled={busy} onClick={handleRecover}>
            確認接回原進度
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
