import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass, ShieldCheck } from 'lucide-react';
import { backend, isDemoMode } from '../../services/backend';
import { applyTheme } from '../../themes/themes';

export function HostLoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyTheme('campus');
    backend.getHostAccount().then((acc) => {
      if (acc?.isApproved) navigate('/host/dashboard');
    }).catch(() => setError('無法檢查登入狀態，請稍後再試。'));
  }, [navigate]);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) {
      setError('請輸入 Email 與密碼。');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('密碼長度至少需要 6 個字元。');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const acc = await backend.signInHostWithEmail(email, password);
        if (acc.isApproved) navigate('/host/dashboard');
        else setError('此帳號尚未獲得主持人權限核准，請聯繫系統管理者在 host_profiles 將 is_approved 設為 true。');
      } else {
        const res = await backend.signUpHostWithEmail(email, password, displayName);
        if (res.needsEmailConfirm) {
          setInfo('註冊成功！請先至信箱點擊驗證信連結，再回來登入。首位註冊者將自動成為管理者。');
          setMode('login');
        } else if (res.account?.isApproved) {
          navigate('/host/dashboard');
        } else {
          setInfo('帳號已建立，待管理者核准後即可登入後台（第一位註冊的帳號會自動成為管理者）。');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : mode === 'login' ? '登入失敗，請確認帳號密碼。' : '註冊失敗。');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      const acc = await backend.signInHostWithGoogle();
      if (acc.isApproved) navigate('/host/dashboard');
      else if (acc.id !== 'pending') {
        setError('此 Google 帳號尚未獲得主持人權限核准，請聯繫系統管理者加入白名單。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google 登入失敗（若尚未設定 OAuth，請改用 Email 密碼登入）。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[460px] flex flex-col gap-5">
        <button type="button" className="self-start btn-outline text-sm" onClick={() => navigate('/')}>
          <ArrowLeft size={16} />
          返回玩家入場頁
        </button>

        <div className="surface-panel p-6 flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-full border-2 border-[var(--primary)] text-[var(--primary)] shrink-0">
              <Compass size={22} />
            </span>
            <div>
              <h1 className="text-xl font-bold">主持人管理後台</h1>
              <p className="text-sm text-[var(--ink-muted)]">設計劇本、AI 輔助出題與即時控場</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-muted)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setInfo(null);
              }}
              className={`min-h-[40px] text-sm rounded-[var(--radius-sm)] cursor-pointer ${
                mode === 'login' ? 'bg-[var(--surface)] font-bold text-[var(--ink)] border border-[var(--border)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              帳號密碼登入
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setInfo(null);
              }}
              className={`min-h-[40px] text-sm rounded-[var(--radius-sm)] cursor-pointer ${
                mode === 'signup' ? 'bg-[var(--surface)] font-bold text-[var(--ink)] border border-[var(--border)]' : 'text-[var(--ink-muted)]'
              }`}
            >
              註冊主持人帳號
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="flex flex-col gap-3.5">
            {mode === 'signup' && (
              <div className="flex flex-col gap-1">
                <label htmlFor="host-name" className="text-sm font-medium text-[var(--ink-muted)]">
                  顯示名稱
                </label>
                <input
                  id="host-name"
                  type="text"
                  className="field-input"
                  placeholder="例如：陳老師"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            )}
            <div className="flex flex-col gap-1">
              <label htmlFor="host-email" className="text-sm font-medium text-[var(--ink-muted)]">
                Email 帳號
              </label>
              <input
                id="host-email"
                type="email"
                autoComplete="email"
                required
                className="field-input"
                placeholder="name@school.edu.tw"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="host-password" className="text-sm font-medium text-[var(--ink-muted)]">
                密碼{mode === 'signup' ? '（至少 6 碼）' : ''}
              </label>
              <input
                id="host-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'signup' ? 6 : undefined}
                className="field-input"
                placeholder="請輸入密碼"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {error && (
              <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="alert">
                {error}
              </p>
            )}
            {info && (
              <p className="text-sm text-[var(--success)] bg-[var(--success-bg)] px-3 py-2 rounded-[var(--radius-sm)]" role="status">
                {info}
              </p>
            )}

            <button type="submit" className="btn-primary w-full text-base" disabled={busy}>
              {busy ? '處理中...' : mode === 'login' ? '登入主持人後台' : '建立主持人帳號'}
            </button>
          </form>

          <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)]">
            <span className="flex-1 border-t border-[var(--border)]" />
            <span>或</span>
            <span className="flex-1 border-t border-[var(--border)]" />
          </div>

          <button type="button" className="btn-outline w-full text-sm" disabled={busy} onClick={handleGoogleLogin}>
            {isDemoMode ? '以示範主持人身分一鍵進入' : '使用 Google 帳號登入'}
          </button>

          <div className="surface-muted p-3 text-xs flex items-start gap-2 border border-[var(--border)] text-[var(--ink-muted)]">
            <ShieldCheck size={16} className="text-[var(--secondary)] shrink-0 mt-0.5" />
            <p>
              {isDemoMode
                ? '本機即時示範模式中，任一帳號或上方一鍵按鈕皆可直接體驗完整後台功能。'
                : '第一位成功註冊的主持人帳號將自動核准為系統管理者；後續新增的老師帳號需由管理者核准。'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
