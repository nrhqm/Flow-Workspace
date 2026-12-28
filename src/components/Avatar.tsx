import React, { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-24 h-24 text-2xl',
};

const BG_PALETTE = [
  'bg-indigo-100 text-indigo-700',
  'bg-sky-100 text-sky-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-800',
  'bg-slate-200 text-slate-700',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FW';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getToneClass(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) {
    sum += name.charCodeAt(i);
  }
  return BG_PALETTE[sum % BG_PALETTE.length];
}

export const Avatar: React.FC<AvatarProps> = ({ src, name, size = 'md', className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_MAP[size]} rounded-full object-cover shrink-0 bg-slate-100 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${SIZE_MAP[size]} rounded-full shrink-0 font-semibold flex items-center justify-center select-none ${getToneClass(
        name
      )} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};

interface AvatarStackProps {
  members: Array<{ uid: string; name: string; photoUrl?: string }>;
  maxVisible?: number;
  size?: 'xs' | 'sm';
}

export const AvatarStack: React.FC<AvatarStackProps> = ({ members, maxVisible = 3, size = 'xs' }) => {
  const visible = members.slice(0, maxVisible);
  const extra = Math.max(0, members.length - maxVisible);

  return (
    <div className="flex items-center -space-x-2">
      {visible.map((m) => (
        <Avatar
          key={m.uid}
          src={m.photoUrl}
          name={m.name}
          size={size}
          className="ring-2 ring-white"
        />
      ))}
      {extra > 0 && (
        <span
          className={`${
            size === 'xs' ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'
          } rounded-full bg-slate-100 text-slate-600 font-semibold flex items-center justify-center ring-2 ring-white tabular-nums`}
        >
          +{extra}
        </span>
      )}
    </div>
  );
};
