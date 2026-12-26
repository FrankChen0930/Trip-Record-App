import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  /** Blocks repeat presses and shows progress. The label stays, so the accessible name does not jump. */
  busy?: boolean;
}

/** Shared action button; styles live in app/ui.css. */
export function Button({ variant = 'primary', size = 'md', icon, busy = false, disabled, className = '', children, ...rest }: ButtonProps) {
  return <button className={`ui-btn ui-btn-${variant} ${size === 'sm' ? 'ui-btn-sm' : ''} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
    {busy ? <LoaderCircle aria-hidden="true" className="ui-spin" /> : icon}{children}
  </button>;
}
