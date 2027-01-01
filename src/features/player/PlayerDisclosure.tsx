import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Reading } from '../../components/ui/Reading';

export function PlayerDisclosure({ className, label, children }: {
  className: string; label: ReactNode; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return <div className={className}>
    <button type="button" className="player-disclosure" aria-expanded={expanded} aria-controls={panelId}
      onClick={() => setExpanded(!expanded)}>
      {label}
      <span className="text-sm"><Reading>{expanded ? '收合' : '展開'}</Reading></span>
      <ChevronDown size={18} aria-hidden="true"/>
    </button>
    <div id={panelId} hidden={!expanded}>{expanded && children}</div>
  </div>;
}
