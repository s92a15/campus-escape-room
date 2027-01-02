import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import * as z from 'zod/v4/mini';
import { WindRose } from '../../components/ui/Adventure';
import { FullscreenButton } from '../../components/ui/FullscreenButton';
import { HostLoading } from '../../components/ui/HostLoading';
import { PlayerManualButton } from '../player/PlayerManualButton';
import { backend, isDemoMode } from '../../services/backend';
import { applyTheme } from '../../themes/themes';
import '../../styles/host.css';

const actions = {
  login: '登入主持人後台', signup: '申請主持人帳號', forgot: '寄送重設密碼信', reset: '設定新密碼',
};
type Mode = keyof typeof actions;
type RegistrationState = 'checking' | 'open' | 'closed' | 'failed';
const pendingMessage = '等待管理者核准';

function authErrorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : null;
}

function authError(error: unknown, mode: Mode) {
  switch (authErrorCode(error)) {
    case 'invalid_credentials': return '電子信箱或密碼不正確。';
    case 'email_not_confirmed': return '請先開啟驗證信，確認信箱。';
    case 'email_exists':
    case 'user_already_exists': return '信箱已註冊，請登入或重設密碼。';
    case 'weak_password': return '密碼太弱，請加長並混用英文和數字。';
    case 'same_password': return '新密碼不能和舊密碼相同。';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return '操作次數過多，請稍後再試。';
    default: return mode === 'reset' ? '無法重設密碼，請重新申請重設信。' : `${actions[mode]}失敗，請檢查網路後再試。`;
  }
}

export function HostLoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [link] = useState(() => params.get('link'));
  const [checking, setChecking] = useState(link !== 'reset' && link !== 'expired');
  const [mode, setMode] = useState<Mode>(link === 'reset' && backend.hostEmail ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [error, setError] = useState<string | null>(link === 'expired' ? '信件連結已失效，請重新申請或聯絡學校的網站管理員。' : null);
  const [info, setInfo] = useState<string | null>(link === 'confirmed' ? '信箱已驗證，請登入查看核准狀態。' : null);
  const [busy, setBusy] = useState(false);
  const [registration, setRegistration] = useState<RegistrationState>(backend.hostRegistration ? 'checking' : 'open');

  useEffect(() => {
    const service = backend.hostRegistration;
    if (!service || mode !== 'login') return;
    let active = true;
    if (registration === 'checking') {
      service.getStatus().then(status => {
        if (active) setRegistration(status.open ? 'open' : 'closed');
      }).catch(() => {
        if (active) setRegistration('failed');
      });
    }
    const refresh = () => setRegistration('checking');
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [mode, registration]);

  useEffect(() => {
    applyTheme('campus');
    if (link) navigate('/host', { replace: true });
    if (link === 'reset' || link === 'expired') return;
    let active = true;
    backend.getHostAccount().then(account => {
      if (!active) return;
      if (account?.isApproved) return navigate('/host/dashboard', { replace: true });
      if (account) setInfo(pendingMessage);
      setChecking(false);
    }).catch(() => {
      if (!active) return;
      setError('無法檢查登入狀態，請稍後再試。');
      setChecking(false);
    });
    return () => { active = false; };
  }, [link, navigate]);

  function switchMode(next: Mode) {
    setMode(next);
    setVisible(false);
    setPassword('');
    setEmailError(undefined);
    setPasswordError(undefined);
    setError(null);
    setInfo(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || (mode === 'signup' && registration !== 'open')) return;
    setError(null);
    setInfo(null);
    const address = email.trim();
    const emailIssue = mode === 'reset' ? undefined : !address ? '請輸入電子信箱。'
      : !z.email().safeParse(address).success ? '請輸入完整的電子信箱，例如 name@school.edu.tw。' : undefined;
    const passwordIssue = mode === 'forgot' ? undefined : !password ? '請輸入密碼。'
      : password.length < 6 ? '密碼至少需要 6 個字元。' : undefined;
    setEmailError(emailIssue);
    setPasswordError(passwordIssue);
    if (emailIssue || passwordIssue) return;
    setBusy(true);
    try {
      if (mode === 'forgot' && backend.hostEmail) {
        await backend.hostEmail.requestReset(address);
        switchMode('login');
        setInfo('若此信箱已註冊，請收取重設密碼信。');
      } else if (mode === 'reset' && backend.hostEmail) {
        await backend.hostEmail.updatePassword(password);
        switchMode('login');
        try {
          await backend.signOutHost();
          setInfo('密碼已更新，請用新密碼登入。');
        } catch {
          setError('密碼已更新。自動登出失敗，離開前請登出。');
        }
      } else if (mode === 'signup') {
        const result = await backend.signUpHostWithEmail(address, password, displayName.trim());
        if (result.account?.isApproved) navigate('/host/dashboard');
        else {
          switchMode('login');
          setInfo(result.needsEmailConfirm ? '請先驗證信箱，再等待管理者核准。' : pendingMessage);
        }
      } else if (mode === 'login') {
        const account = await backend.signInHostWithEmail(address, password);
        if (account.isApproved) navigate('/host/dashboard');
        else {
          setPassword('');
          setVisible(false);
          setInfo(pendingMessage);
        }
      }
    } catch (failure) {
      if (mode === 'signup' && authErrorCode(failure) === 'signup_disabled') {
        switchMode('login');
        setRegistration('closed');
      } else {
        setError(authError(failure, mode));
      }
    } finally {
      setBusy(false);
    }
  }

  async function leaveRecovery(destination: '/' | '/host') {
    if (mode === 'reset') {
      setBusy(true);
      try {
        await backend.signOutHost();
      } catch {
        setError('無法登出，請檢查網路後再試。');
        return;
      } finally {
        setBusy(false);
      }
    }
    if (destination === '/') navigate('/');
    else switchMode('login');
  }

  async function enterDemo() {
    if (!isDemoMode) return;
    setBusy(true);
    try {
      await backend.signInHostWithEmail('', '');
      navigate('/host/dashboard');
    } catch {
      setError('無法開啟示範模式，請確認瀏覽器允許本機儲存。');
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <HostLoading page="login"/>;

  return (
    <div className="atlas-page host-login flex flex-col items-center justify-center px-4 py-7">
      <main className="w-full max-w-[490px] flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="btn-outline" disabled={busy} onClick={() => leaveRecovery('/')}>
            <ArrowLeft size={18}/>返回玩家入場頁
          </button>
          <FullscreenButton />
        </div>
        <div className="join-sheet">
          <WindRose wax />
          <header className="text-center">
            <h1 className="ornament-title">主持人後台</h1>
          </header>
          {mode === 'login' || mode === 'signup' ? <>
            {isDemoMode && <button type="button" className="btn-secondary w-full" disabled={busy} onClick={enterDemo}>
              一鍵體驗老師後台
            </button>}
            <div className="auth-modes">
              <button type="button" aria-pressed={mode === 'login'} disabled={busy}
                onClick={() => { if (mode !== 'login') switchMode('login'); }}>登入</button>
              {registration === 'open' ? <button type="button" aria-pressed={mode === 'signup'} disabled={busy}
                onClick={() => { if (mode !== 'signup') switchMode('signup'); }}>{actions.signup}</button>
                : registration === 'failed' ? <button type="button" disabled={busy}
                  onClick={() => setRegistration('checking')}>重查註冊狀態</button>
                : <span role="status" className="flex items-center justify-center text-sm font-medium">
                  {registration === 'closed' ? '暫不開放註冊' : '確認註冊狀態…'}
                </span>}
            </div>
            {registration === 'failed' && <p className="entry-error" role="alert">目前無法確認註冊狀態，仍可登入。</p>}
          </> : <h2 className="text-xl font-bold">{mode === 'reset' ? '設定新密碼' : '忘記密碼'}</h2>}

          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {info && <div className="approval-note" role="status"><strong>{info}</strong>
              {info === pendingMessage && <p>重新登入查詢，不另寄信。</p>}
            </div>}
            {isDemoMode && <strong className="text-sm">本機示範，請勿輸入真實密碼。</strong>}
            {mode === 'signup' && <div className="join-field">
              <label htmlFor="host-name">顯示名稱（選填）</label>
              <input id="host-name" autoComplete="nickname" className="field-input" placeholder="例如：陳老師"
                value={displayName} onChange={event => setDisplayName(event.target.value)} />
            </div>}
            {mode !== 'reset' && <div className="join-field">
              <label htmlFor="host-email">電子信箱（必填）</label>
              <input id="host-email" type="email" autoComplete="email" required className="field-input"
                placeholder="例如：name@school.edu.tw" value={email} aria-invalid={!!emailError}
                aria-describedby={emailError ? 'email-error' : undefined}
                onChange={event => { setEmail(event.target.value); setEmailError(undefined); }} />
              {emailError && <p className="entry-error" role="alert" id="email-error">{emailError}</p>}
            </div>}
            {mode !== 'forgot' && <div className="join-field">
              <label htmlFor="host-password">{mode === 'reset' ? '新密碼' : '密碼'}（必填，至少 6 個字元）</label>
              <div className="password-field">
                <input id="host-password" type={visible ? 'text' : 'password'} required minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className="field-input"
                  placeholder={mode === 'login' ? '請輸入密碼' : '請設定密碼'} value={password} aria-invalid={!!passwordError}
                  aria-describedby={passwordError ? 'password-error' : undefined}
                  onChange={event => { setPassword(event.target.value); setPasswordError(undefined); }} />
                <button type="button" aria-label={visible ? '隱藏密碼' : '顯示密碼'} onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={19}/> : <Eye size={19}/>}{visible ? '隱藏' : '顯示'}
                </button>
              </div>
              {passwordError && <p className="entry-error" role="alert" id="password-error">{passwordError}</p>}
              {mode === 'login' && <button type="button" className="entry-link justify-self-end" disabled={busy}
                onClick={() => backend.hostEmail ? switchMode('forgot') : setInfo('本機示範不會儲存密碼。請選「一鍵體驗老師後台」。')}>
                忘記密碼？
              </button>}
            </div>}
            {error && <p className="entry-error" role="alert">{error}</p>}
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? '處理中…' : mode === 'signup' ? '送出申請' : actions[mode]}
            </button>
            {(mode === 'forgot' || mode === 'reset') && <button type="button" className="entry-link" disabled={busy}
              onClick={() => leaveRecovery('/host')}>返回登入</button>}
          </form>
          <p className="entry-hint flex items-start gap-2">
            <ShieldCheck size={19} className="shrink-0 mt-0.5"/>
            {isDemoMode ? '資料只存本機。共用裝置用完請登出。'
              : mode === 'signup' ? '信箱用於登入、驗證與重設密碼。勿填學生個資。' : '共用裝置用完請登出。'}
          </p>
          {(mode === 'login' || mode === 'signup') && <PlayerManualButton />}
        </div>
      </main>
    </div>
  );
}
