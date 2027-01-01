import type { ReactNode } from 'react';
import { isDemoMode } from '../../services/backendConfig';
import { WindRose } from './Adventure';
import { FullscreenButton } from './FullscreenButton';

export function LibraryBar({ children }: { children: ReactNode }) {
  return <header className="field-bar">
    <div className="library-bar max-w-[1400px] mx-auto px-4 sm:px-6">
      <div className="flex items-center gap-2.5 min-w-0">
        <WindRose />
        <span className="font-display font-bold text-lg">謎境校園 · 主持人後台</span>
        <FullscreenButton compact />
        {isDemoMode && <span className="text-xs text-[var(--ink-muted)]">本機示範模式</span>}
      </div>
      <div className="paired-actions">{children}</div>
    </div>
  </header>;
}
