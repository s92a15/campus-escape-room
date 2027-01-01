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

  const radius =
    frame === 'stamp-seal' || frame === 'wax-seal'
      ? '9999px'
      : frame === 'hex-tactical'
      ? '10px'
      : '4px';

  return (
    <div
      className={`emblem inline-flex items-center justify-center shrink-0 ${unlocked ? 'earned' : ''}`}
      style={{
        width: dim,
        height: dim,
        borderRadius: radius,
        backgroundColor: unlocked ? badge.color || 'var(--primary)' : 'var(--surface-muted)',
        color: unlocked ? '#FFFFFF' : 'var(--ink-muted)',
        border: unlocked
          ? frame === 'stamp-seal'
            ? '3px double #FFFFFF'
            : '2px solid var(--border-strong)'
          : '1.5px dashed var(--border-strong)',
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
