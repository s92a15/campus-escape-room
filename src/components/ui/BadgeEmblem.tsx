import { Award, BookOpen, Compass, Crown, KeyRound, Lock, MapPin, Music, Shield, Sparkles, Star, Waves } from 'lucide-react';
import type { BadgeConfig, ThemeId } from '../../types/domain';
import { THEMES } from '../../themes/themes';

const ICONS = {
  Compass,
  Waves,
  BookOpen,
  Crown,
  KeyRound,
  MapPin,
  Music,
  Shield,
  Sparkles,
  Star,
  Award,
};

interface BadgeEmblemProps {
  badge: BadgeConfig;
  themeId: ThemeId;
  unlocked: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function BadgeEmblem({ badge, themeId, unlocked, size = 'md' }: BadgeEmblemProps) {
  const Icon = ICONS[badge.iconName as keyof typeof ICONS] ?? Award;
  const frame = THEMES[themeId]?.badgeFrameStyle ?? 'stamp-seal';
  const dim = size === 'sm' ? 40 : size === 'lg' ? 84 : 58;
  const iconSize = size === 'sm' ? 18 : size === 'lg' ? 36 : 26;

  if (frame !== 'stamp-seal') {
    return <div className={`insignia ${unlocked ? 'earned' : ''}`} data-frame={frame} title={badge.label}
      role="img" aria-label={`${badge.label} · ${unlocked ? '已獲得' : '未解鎖'}`} style={{ width: dim, height: dim }}>
      <svg viewBox="0 0 100 100" className="insignia-rim" fill="var(--seal)" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" aria-hidden="true">
        {frame === 'wax-seal' ? <>
          <path d="M50 4Q63 0 70 9T85 18Q99 24 95 40T97 58Q98 71 86 77T70 92Q63 99 49 95T28 94Q16 91 14 80T4 62Q0 51 5 41T10 23Q15 11 28 12T50 4Z"/>
          <circle cx="50" cy="50" r="37"/><circle cx="50" cy="50" r="32" strokeWidth="3" strokeDasharray="1.5 4.78"/>
          <path d="M42 12l8-6 8 6-8 6zM42 88l8-6 8 6-8 6z" fill="currentColor"/>
        </> : frame === 'hex-tactical' ? <>
          <path d="M50 2 92 26V74L50 98 8 74V26Z"/><path d="M50 10 85 30V70L50 90 15 70V30Z" strokeDasharray="33 7"/>
          <path d="M4 38h14M4 50h9M4 62h14M96 38H82M96 50h-9M96 62H82M41 79l9 5 9-5" strokeWidth="4"/>
        </> : <>
          <path d="M4 4h92v32q-11 14 0 28v32H4V64q11-14 0-28Z"/><path d="M12 23V12h76v11M12 77v11h76V77M14 29h72M14 71h72" strokeDasharray="5 3"/>
          <path d="M24 18h52M24 82h52" strokeWidth="5"/>
        </>}
        {unlocked && <circle cx="50" cy="15" r="4.5" fill={badge.color || 'currentColor'} strokeWidth="1.5"/>}
      </svg>
      {!unlocked ? <Lock size={Math.round(iconSize * .8)}/> : badge.imageUrl ? <img alt="" src={badge.imageUrl}/> : <Icon size={iconSize}/>}
    </div>;
  }

  const radius = '9999px';

  return (
    <div
      className={`emblem inline-flex items-center justify-center shrink-0 ${unlocked ? 'earned' : ''}`}
      style={{
        width: dim,
        height: dim,
        borderRadius: radius,
        backgroundColor: unlocked ? badge.color || 'var(--primary)' : 'var(--surface-muted)',
        color: unlocked ? '#FFFFFF' : 'var(--ink-muted)',
        border: unlocked ? '3px double #FFFFFF' : '1.5px dashed var(--border-strong)',
        opacity: unlocked ? 1 : 0.65,
      }}
      title={badge.label}
    >
      {badge.imageUrl && unlocked ? (
        <img
          src={badge.imageUrl}
          alt={badge.label}
          className="w-full h-full object-cover"
          style={{ borderRadius: radius }}
        />
      ) : unlocked ? (
        <Icon size={iconSize} />
      ) : (
        <Lock size={Math.round(iconSize * 0.8)} />
      )}
    </div>
  );
}
