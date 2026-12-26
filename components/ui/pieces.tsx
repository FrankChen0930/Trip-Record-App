import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { avatarTone, initial, type PlaceKey, type SceneKey } from '@/lib/scene';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { Landscape } from '@/components/scene/Landscape';

const tones = ['a', 'b', 'c', 'd', 'e', 'f'];
export type Tint = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

export function IconButton({ label, danger, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean }) {
  return <button type="button" aria-label={label} title={label} data-danger={danger || undefined} className={`ui-icon-btn ${className}`} {...rest} />;
}
export function Bubble({ tint = 'a', children }: { tint?: Tint; children: ReactNode }) {
  return <span className="ui-bubble" data-tint={tint} aria-hidden="true">{children}</span>;
}
/** `id` keeps the colour stable; the name is always available to assistive tech. */
export function Avatar({ id, name, size = 34, labelled = false }: { id: string; name: string; size?: number; labelled?: boolean }) {
  const tone = tones[avatarTone(id)];
  return <span className="ui-avatar" data-tint={tone} title={name} role={labelled ? 'img' : undefined} aria-label={labelled ? name : undefined} aria-hidden={labelled ? undefined : true}
    style={{ '--avatar': `${size}px`, '--tone': `var(--tint-${tone})` } as React.CSSProperties}>{initial(name)}</span>;
}
export function Person({ id, name, size = 28 }: { id: string; name: string; size?: number }) {
  return <span className="ui-person"><Avatar id={id} name={name} size={size} /><span>{name}</span></span>;
}
export function AvatarStack({ people, max = 5, size = 34 }: { people: { id: string; name: string }[]; max?: number; size?: number }) {
  if (!people.length) return null;
  const more = people.length - max;
  return <span className="ui-avatars" role="img" aria-label={`旅伴：${people.map(p => p.name).join('、')}`}>
    {people.slice(0, max).map(p => <Avatar key={p.id} id={p.id} name={p.name} size={size} />)}
    {more > 0 && <span className="ui-avatar" aria-hidden="true" style={{ '--avatar': `${size}px` } as React.CSSProperties}>+{more}</span>}
  </span>;
}
export function EmptyState({ place = 'place', title, children, action }: { place?: PlaceKey; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="ui-empty"><PlaceArt place={place} /><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}
export function Notice({ tone = 'info', children, className = '', ...rest }: HTMLAttributes<HTMLDivElement> & { tone?: 'info' | 'success' | 'warning' | 'danger' }) {
  const Icon = tone === 'success' ? CircleCheck : tone === 'info' ? Info : TriangleAlert;
  return <div data-tone={tone} className={`ui-notice ${className}`} {...rest}><Icon aria-hidden="true" /><div className="min-w-0 flex-1">{children}</div></div>;
}
export function Disclosure({ summary, icon, children, className = '', ...rest }: HTMLAttributes<HTMLDetailsElement> & { summary: ReactNode; icon?: ReactNode; open?: boolean }) {
  return <details className={`ui-disclosure ${className}`} {...rest}><summary>{icon}{summary}</summary><div>{children}</div></details>;
}
export function PageHead({ scene, title, children, actions }: { scene: SceneKey; title: string; children?: ReactNode; actions?: ReactNode }) {
  return <header className="ui-page-head"><Landscape scene={scene} /><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions}</header>;
}
