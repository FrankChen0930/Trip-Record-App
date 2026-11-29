import type { HTMLAttributes, CSSProperties } from 'react';

type Tone = 'brand' | 'neutral' | 'success' | 'warning' | 'danger';

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
}

// 標籤 / pill primitive。輕量底 + 同色系深字，符合設計系統規範。
const toneStyle: Record<Tone, CSSProperties> = {
  brand: { background: 'var(--color-primary-soft)', color: 'var(--color-primary-strong)' },
  neutral: { background: 'var(--color-surface-muted)', color: 'var(--color-ink-muted)' },
  success: { background: 'var(--color-success-soft)', color: 'var(--color-success-ink)' },
  warning: { background: 'var(--color-warning-soft)', color: 'var(--color-warning-ink)' },
  danger: { background: 'var(--color-danger-soft)', color: 'var(--color-danger-ink)' },
};

export function Badge({ tone = 'brand', className = '', style, ...rest }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center ${className}`}
      style={{
        fontSize: 11,
        fontWeight: 500,
        lineHeight: 1.4,
        padding: '3px 9px',
        borderRadius: 'var(--radius-pill)',
        whiteSpace: 'nowrap',
        ...toneStyle[tone],
        ...style,
      }}
      {...rest}
    />
  );
}
