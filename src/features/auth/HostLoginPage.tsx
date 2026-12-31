import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass, ShieldCheck } from 'lucide-react';
import { backend, isDemoMode } from '../../services/backend';
import { applyTheme } from '../../themes/themes';

export function HostLoginPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    applyTheme('campus');
    backend.getHostAccount().then((acc) => {
      if (acc?.isApproved) navigate('/host/dashboard');
    });
  }, [navigate]);

  const handleLogin = async () => {
    setError(null);
    setBusy(true);
    try {
      const acc = await backend.signInHostWithGoogle();
      if (acc.isApproved) navigate('/host/dashboard');
      else if (acc.id !== 'pending') {
        setError('此 Google 帳號尚未獲得主持人權限核准，請聯繫系統管理者加入白名單。');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[440px] flex flex-col gap-5">
        <button type="button" className="self-start btn-outline text-sm" onClick={() => navigate('/')}>
          <ArrowLeft size={16} />
          返回玩家入場頁
        </button>

        <div className="surface-panel p-6 flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-full border-2 border-[var(--primary)] text-[var(--primary)]">
              <Compass size={22} />
            </span>
            <div>
              <h1 className="text-xl font-bold">主持人管理後台</h1>
              <p className="text-sm text-[var(--ink-muted)]">設計劇本、AI 輔助出題與即時控場</p>
            </div>
          </div>

          <div className="surface-muted p-4 text-sm flex items-start gap-2.5 border border-[var(--border)]">
            <ShieldCheck size={18} className="text-[var(--secondary)] shrink-0 mt-0.5" />
            <p>
              {isDemoMode
                ? '目前為「本機即時示範模式」（尚未填入 Supabase 環境變數）。點擊下方按鈕即可免登入體驗完整劇本工坊、AI 助手、A4 列印包、控場台與大螢幕投影。'
                : '請使用學校核准的 Google 帳號登入，系統將驗證主持人白名單權限。'}
            </p>
          </div>

          {error && (
            <p className="text-sm text-[var(--danger)] bg-[var(--danger-bg)] px-3 py-2 rounded-[var(--radius-sm)]">
              {error}
            </p>
          )}

          <button type="button" className="btn-primary w-full text-base" disabled={busy} onClick={handleLogin}>
            {busy ? '登入中...' : isDemoMode ? '以示範主持人身分進入後台' : '使用 Google 帳號登入'}
          </button>
        </div>
      </div>
    </div>
  );
}
