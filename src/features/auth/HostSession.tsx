import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { backend } from '../../services/backend';

type Session = { kind: 'active'; identity: string } | { kind: 'redirect'; to: '/' | '/host' };

export function HostSession({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  useEffect(() => backend.subscribeHostSession(identity => {
    setSession(current => {
      if (current?.kind === 'redirect') return current;
      if (!identity) return { kind: 'redirect', to: current ? '/' : '/host' };
      if (!current) return { kind: 'active', identity };
      return current.identity === identity ? current : { kind: 'redirect', to: '/host' };
    });
  }), []);

  if (!session) return <p role="status" className="min-h-dvh grid place-items-center">正在確認登入狀態…</p>;
  if (session.kind === 'redirect') return <Navigate to={session.to} replace />;
  return children;
}
