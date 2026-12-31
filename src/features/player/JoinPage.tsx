import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Compass, KeyRound, QrCode, Users } from 'lucide-react';
import { backend, isDemoMode } from '../../services/backend';
import { SEED_ROOM_CODE } from '../../data/seedBlueprint';
import { CharacterSlotInput } from '../../components/ui/CharacterSlotInput';
import { QrScannerModal } from '../../components/ui/QrScannerModal';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { applyTheme } from '../../themes/themes';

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
  const [roomCode, setRoomCode] = useState((searchParams.get('room') || '').toUpperCase());
  const [displayName, setDisplayName] = useState('');
  const [studentMeta, setStudentMeta] = useState('');
  const [teamId, setTeamId] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [roomInfo, setRoomInfo] = useState<Awaited<ReturnType<typeof backend.peekRoomInfo>>>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverRoomCode, setRecoverRoomCode] = useState('');
  const [recoverCode, setRecoverCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyTheme('campus');
  }, []);

  useEffect(() => {
    if (roomCode.length === 6) {
      backend
        .peekRoomInfo(roomCode)
        .then((info) => {
          setRoomInfo(info);
          if (info) {
            applyTheme(info.themeId);
            if (info.teams.length > 0 && !teamId) setTeamId(info.teams[0].id);
          }
        })
        .catch(() => setRoomInfo(null));
    } else {
      setRoomInfo(null);
    }
  }, [roomCode, teamId]);

  const handleScan = (text: string) => {
    try {
      const url = new URL(text);
      const param = url.searchParams.get('room') || url.hash.match(/room=([A-Z0-9]{6})/i)?.[1];
      if (param) {
        setRoomCode(param.toUpperCase());
        return;
      }
    } catch {
      // plain room code fallback
    }
    const clean = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    if (clean) setRoomCode(clean);
  };

  const handleJoin = async () => {
    setError(null);
    if (roomCode.length !== 6) {
      setError('請輸入完整的 6 碼房間代碼。');
      return;
    }
    if (!displayName.trim()) {
      setError('請輸入你的冒險暱稱。');
      return;
    }
    setBusy(true);
    try {
      const session = await backend.joinRoom({
        roomCode,
        displayName,
        studentMeta,
        teamId: roomInfo?.playMode === 'TEAM' ? teamId : undefined,
        newTeamName: roomInfo?.playMode === 'TEAM' && newTeamName.trim() ? newTeamName.trim() : undefined,
      });
      savePlayerSession(session);
      navigate('/play');
    } catch (err) {
      setError(err instanceof Error ? err.message : '加入失敗，請再試一次。');
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async () => {
    setError(null);
    if (recoverRoomCode.length !== 6 || recoverCode.length !== 6) {
      setError('請輸入 6 碼房碼與 6 碼重連碼。');
      return;
    }
    setBusy(true);
    try {
      const session = await backend.recoverSession(recoverRoomCode, recoverCode);
      savePlayerSession(session);
      setRecoverOpen(false);
      navigate('/play');
    } catch (err) {
      setError(err instanceof Error ? err.message : '重連失敗');
    } finally {
      setBusy(false);
    }
  };

  const saved = loadPlayerSession();

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full border-2 border-[var(--primary)] text-[var(--primary)] shrink-0">
              <Compass size={20} />
            </span>
            <span className="font-display font-bold text-lg truncate">謎境校園</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isDemoMode && (
              <span className="hidden sm:inline-flex items-center px-2.5 py-1 text-xs rounded-[var(--radius-sm)] bg-[var(--surface-muted)] text-[var(--ink-muted)] border border-[var(--border)]">
                本機即時示範模式
              </span>
            )}
            <button type="button" className="btn-outline text-sm" onClick={() => navigate('/host')}>
              主持人登入
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-[440px] flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-bold tracking-tight">加入解謎冒險</h1>
            <p className="text-[var(--ink-muted)]">輸入房碼或掃描現場海報，立即與隊友出發。</p>
          </div>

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

          <div className="surface-panel p-5 sm:p-6 flex flex-col gap-5">
            <button type="button" className="btn-primary w-full text-base" onClick={() => setScannerOpen(true)}>
              <QrCode size={20} />
              掃描房間 QR Code 加入
            </button>

            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)]">
              <span className="flex-1 border-t border-[var(--border)]" />
              <span>或輸入房間代碼</span>
              <span className="flex-1 border-t border-[var(--border)]" />
            </div>

            <CharacterSlotInput
              id="room-code-input"
              label="輸入 6 碼房間代碼"
              value={roomCode}
              onChange={setRoomCode}
              slotCount={6}
              uppercase
            />

            {isDemoMode && roomCode !== SEED_ROOM_CODE && (
              <button
                type="button"
                className="text-sm text-[var(--primary)] font-medium underline underline-offset-4 self-center cursor-pointer"
                onClick={() => setRoomCode(SEED_ROOM_CODE)}
              >
                帶入範例示範房間 {SEED_ROOM_CODE}（百年校史館之謎）
              </button>
            )}

            {roomInfo && (
              <div className="surface-muted px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm border border-[var(--border)]">
                <span className="font-semibold truncate">{roomInfo.title}</span>
                <span className="text-xs px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--surface)] text-[var(--ink-muted)] shrink-0">
                  {roomInfo.status === 'WAITING' ? '候場中' : roomInfo.status === 'PLAYING' ? '進行中' : roomInfo.status}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="player-name" className="text-sm font-medium text-[var(--ink-muted)]">
                你的冒險暱稱
              </label>
              <input
                id="player-name"
                type="text"
                className="field-input"
                placeholder="例如：圖書偵探小陳"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="player-meta" className="text-sm font-medium text-[var(--ink-muted)]">
                班級座號{roomInfo?.requireClassSeat ? '（必填）' : '（選填）'}
              </label>
              <input
                id="player-meta"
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

            <button type="button" className="btn-secondary w-full text-base" disabled={busy} onClick={handleJoin}>
              {busy ? '加入中...' : '進入大廳'}
            </button>
          </div>

          <button
            type="button"
            className="text-sm text-[var(--ink-muted)] underline underline-offset-4 self-center inline-flex items-center gap-1.5 cursor-pointer"
            onClick={() => {
              setRecoverRoomCode(roomCode);
              setError(null);
              setRecoverOpen(true);
            }}
          >
            <KeyRound size={15} />
            意外斷線？輸入 6 碼重連碼接續進度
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
            slotCount={6}
            uppercase
          />
          <CharacterSlotInput
            id="recover-code"
            label="一次性重連碼"
            value={recoverCode}
            onChange={setRecoverCode}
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
