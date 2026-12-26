'use client';

import { TransitionLink } from '@/features/transitions/TransitionLink';
import { BookOpen, Camera, House, Route, Tags, Users, Wallet, type LucideIcon } from 'lucide-react';
import { useParams, usePathname } from 'next/navigation';

interface TabItem {
  label: string;
  icon: LucideIcon;
  href: string;
  matchPath: string;
}

export default function BottomTabs() {
  const params = useParams();
  const pathname = usePathname();
  const tripId = params?.id as string | undefined;

  // 根據是否在旅程內，顯示不同的 Tab
  const tabs: TabItem[] = tripId
    ? [
        { label: '行程', icon: Route, href: `/trip/${tripId}`, matchPath: `/trip/${tripId}` },
        { label: '日記', icon: BookOpen, href: `/trip/${tripId}/journal`, matchPath: `/trip/${tripId}/journal` },
        { label: '首頁', icon: House, href: '/', matchPath: '/' },
        { label: '照片', icon: Camera, href: `/trip/${tripId}/photos`, matchPath: `/trip/${tripId}/photos` },
        { label: '支出', icon: Wallet, href: `/trip/${tripId}/expense`, matchPath: `/trip/${tripId}/expense` },
      ]
    : [
        { label: '首頁', icon: House, href: '/', matchPath: '/' },
        { label: '群組', icon: Tags, href: '/groups', matchPath: '/groups' },
        { label: '成員', icon: Users, href: '/members', matchPath: '/members' },
      ];

  const isActive = (tab: TabItem) => {
    if (tab.matchPath === '/') return pathname === '/';
    return pathname === tab.matchPath || pathname?.startsWith(tab.matchPath + '/');
  };

  // 旅程子頁同時符合「行程」與自己的分頁，只標示最精確的一個。
  const current = tabs.filter(isActive).sort((a, b) => b.matchPath.length - a.matchPath.length)[0];

  return (
    <nav className="btm-tabs" aria-label="主要功能">
      <div className="btm-tabs-inner">
        {tabs.map((tab) => {
          const active = tab === current;
          return (
            <TransitionLink
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`btm-tab ${active ? 'btm-tab-active' : ''}`}
            >
              <span className={`btm-tab-icon ${active ? 'btm-tab-icon-active' : ''}`}>
                <tab.icon aria-hidden="true" />
              </span>
              <span className="btm-tab-label">{tab.label}</span>
            </TransitionLink>
          );
        })}
      </div>
    </nav>
  );
}
