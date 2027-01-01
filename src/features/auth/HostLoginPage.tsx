import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import * as z from 'zod/v4/mini';
import { WindRose } from '../../components/ui/Adventure';
import { SampleScript } from '../../components/ui/SampleScript';
import { backend, isDemoMode } from '../../services/backend';
import { applyTheme } from '../../themes/themes';
import '../../styles/host.css';

const actions = {
  login: '登入老師後台', signup: '建立老師帳號', forgot: '寄送重設密碼信', reset: '設定新密碼',
};
type Mode = keyof typeof actions;
const pendingMessage = '帳號還在等候核准。請聯絡學校的網站管理員，核准後再登入。';

function authError(error: unknown, mode: Mode) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  switch (code) {
    case 'invalid_credentials': return '電子信箱或密碼不正確。請重新輸入，或使用「忘記密碼」。';
    case 'email_not_confirmed': return '信箱尚未驗證，請點選驗證信中的連結後再登入。';
    case 'email_exists':
    case 'user_already_exists': return '此信箱已註冊，請改用登入或重設密碼。';
    case 'weak_password': return '密碼強度不足，請改用更長、包含英文字母與數字的密碼。';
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

  useEffect(() => {
    applyTheme('campus');
    if (link) navigate('/host', { replace: true });
    if (link === 'reset' || link === 'expired') return;
    let active = true;
    backend.getHostAccount().then(account => {
      if (!active) return;
      if (account?.isApproved) navigate('/host/dashboard', { replace: true });
      else if (account) setInfo(pendingMessage);
    }).catch(() => { if (active) setError('無法檢查登入狀態，請稍後再試。'); });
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
    if (busy) return;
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
        setInfo('若此信箱已註冊，你會收到重設密碼信。請開啟信中連結，也別忘了檢查垃圾郵件。');
      } else if (mode === 'reset' && backend.hostEmail) {
        await backend.hostEmail.updatePassword(password);
        switchMode('login');
        try {
          await backend.signOutHost();
          setInfo('密碼已更新，請用新密碼登入。');
        } catch {
          setError('密碼已更新，但無法自動登出。請檢查網路並在離開共用裝置前登出。');
        }
      } else if (mode === 'signup') {
        const result = await backend.signUpHostWithEmail(address, password, displayName.trim());
        if (result.account?.isApproved) navigate('/host/dashboard');
        else {
          switchMode('login');
          setInfo(result.needsEmailConfirm ? '請先點選驗證信中的連結。驗證信箱後，仍需等候網站管理員核准。' : pendingMessage);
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
      setError(authError(failure, mode));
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

  return (
    <div className="atlas-page host-login flex flex-col items-center justify-center px-4 py-7">
      <main className="w-full max-w-[490px] flex flex-col gap-5">
        <button type="button" className="self-start btn-outline" disabled={busy} onClick={() => leaveRecovery('/')}>
          <ArrowLeft size={18}/>返回玩家入場頁
        </button>
        <div className="join-sheet">
          <WindRose wax />
          <header className="text-center">
            <h1 className="ornament-title">老師後台</h1>
            <p className="entry-hint mt-1">設計劇本、開房並主持遊戲</p>
          </header>
          {mode === 'login' || mode === 'signup' ? <>
            <section className="approval-note">
              {isDemoMode && <p><strong>本機示範免核准，請勿填寫真實密碼。</strong></p>}
              <p><strong>正式站的新帳號須經學校的網站管理員核准，才能使用後台。</strong></p>
              <p>審核沒有固定時限，系統不會另寄核准通知。請回來登入查看結果，或向網站管理員詢問進度。等待時可以先看範例。</p>
              <SampleScript />
            </section>
            <div className="auth-modes">
              {(['login', 'signup'] as const).map(tab => (
                <button type="button" key={tab} aria-pressed={mode === tab} disabled={busy}
                  onClick={() => { if (mode !== tab) switchMode(tab); }}>
                  {tab === 'login' ? '登入' : '註冊老師帳號'}
                </button>
              ))}
            </div>
          </> : <h2 className="text-xl font-bold">{mode === 'reset' ? '設定新密碼' : '忘記密碼'}</h2>}

          <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-3.5">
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
                onClick={() => backend.hostEmail ? switchMode('forgot') : setInfo('本機示範不會儲存密碼，請直接按「一鍵體驗老師後台」。')}>
                忘記密碼？
              </button>}
            </div>}
            {mode === 'forgot' && <p className="entry-hint">請填寫註冊時的信箱，我們會寄出重設密碼連結。</p>}
            {error && <p className="entry-error" role="alert">{error}</p>}
            {info && <p className="entry-hint bg-[var(--surface-muted)] px-3 py-2" role="status">{info}</p>}
            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? '處理中…' : actions[mode]}
            </button>
            {(mode === 'forgot' || mode === 'reset') && <button type="button" className="entry-link" disabled={busy}
              onClick={() => leaveRecovery('/host')}>返回登入</button>}
          </form>
          {isDemoMode && <button type="button" className="btn-outline w-full" disabled={busy} onClick={enterDemo}>
            一鍵體驗老師後台
          </button>}
          <p className="entry-hint flex items-start gap-2">
            <ShieldCheck size={19} className="shrink-0 mt-0.5"/>
            {isDemoMode ? '示範帳號資料只存在這個瀏覽器，不會寄信。共用裝置用完請登出。'
              : '信箱用於登入、驗證與重設密碼，顯示名稱用於識別老師帳號。請勿填入學生個資，共用裝置用完請登出。'}
          </p>
        </div>
      </main>
    </div>
  );
}
