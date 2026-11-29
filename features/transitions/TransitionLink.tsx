'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { shouldInterceptClick, type TransitionKind } from './navigation';
import { useTransitionNavigation } from './TransitionProvider';

type Props = ComponentProps<typeof Link> & { kind?: TransitionKind };

export function TransitionLink({ onClick, kind, ...props }: Props) {
  const navigate = useTransitionNavigation();
  const pathname = usePathname();
  return <Link {...props} onClick={event => {
    onClick?.(event);
    const anchor = event.currentTarget;
    if (!navigate || !shouldInterceptClick({
      button: event.button, defaultPrevented: event.defaultPrevented,
      ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey,
      target: anchor.target, download: anchor.hasAttribute('download'),
    }, anchor.href, pathname, window.location.origin)) return;
    event.preventDefault();
    const rect = anchor.getBoundingClientRect();
    navigate(anchor.href, {
      kind, sourceEl: anchor, scroll: props.scroll, replace: props.replace,
      origin: event.detail === 0 ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: event.clientX, y: event.clientY },
    });
  }} />;
}
