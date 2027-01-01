import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { backend } from '../../services/backend';
import { HostLoading } from '../../components/ui/HostLoading';

type Session = { kind: 'active'; identity: string } | { kind: 'redirect'; to: '/' | '/host' };

export function HostSession({ page, children }: { page: 'studio' | 'dashboard' | 'room'; children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  useEffect(() => backend.subscribeHostSession(identity => {
    setSession(current => {
      if (current?.kind === 'redirect') return current;
      if (!identity) return { kind: 'redirect', to: current ? '/' : '/host' };
      if (!current) return { kind: 'active', identity };
      return current.identity === identity ? current : { kind: 'redirect', to: '/host' };
    });
  }), []);

  if (!session) return <HostLoading page={page}/>;
  if (session.kind === 'redirect') return <Navigate to={session.to} replace />;
  return children;
}
