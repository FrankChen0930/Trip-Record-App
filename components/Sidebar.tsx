'use client';

import { TransitionLink } from '@/features/transitions/TransitionLink';
import { ThemeOptions } from '@/components/ThemeSwitcher';
import { useAppTheme } from '@/features/theme/useAppTheme';
import { APP_THEMES } from '@/features/theme/theme';
import { useParams } from 'next/navigation';
import { Home, Tags, Users, Map, Book, DollarSign, Camera, LayoutDashboard, X, FileText, Compass } from 'lucide-react';
import { TripSettingsEntry } from '@/features/management/Entry';
import '@/features/management/style.css';
import { AuthStatus } from '@/features/auth/components/AuthStatus';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  currentPage: string;
}

export default function Sidebar({ isOpen, onClose, currentPage }: SidebarProps) {
  const { theme } = useAppTheme();
  const params = useParams();
  const tripId = params?.id;

  return (
    <>
      <div
        className={`fixed inset-0 bg-[var(--color-overlay)] backdrop-blur-sm z-[199] transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />
      <div className={`fixed inset-y-0 left-0 w-72 bg-surface/95 backdrop-blur-xl shadow-2xl z-[200] transition-transform duration-500 flex flex-col ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
        inert={!isOpen}
        style={{ transitionTimingFunction: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }}
      >
        <div className="p-8 pb-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xl font-black tracking-tighter" style={{ color: 'var(--color-ink)' }}>TRAVEL</h2>
            <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-[var(--color-bg-page)] transition-colors" style={{ color: 'var(--color-ink-muted)' }}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.3em]" style={{ color: 'var(--color-ink-muted)' }}>Navigation System</p>
        </div>

        <nav className="flex-1 px-4 space-y-1 overflow-y-auto">
          <NavLink href="/" onClick={onClose} icon={<Home className="w-5 h-5" />} label="旅程存檔" sub="Archive" active={currentPage === 'itinerary' && !tripId} />

          <div className="mt-4 pt-4 border-t border-[var(--color-border)] space-y-1">
            <NavLink href="/groups" onClick={onClose} icon={<Tags className="w-5 h-5" />} label="身分組" sub="Groups" active={currentPage === 'groups'} color="blue" />
            <NavLink href="/members" onClick={onClose} icon={<Users className="w-5 h-5" />} label="成員名冊" sub="Members" active={currentPage === 'members'} color="violet" />
            <NavLink href="/places" onClick={onClose} icon={<Compass className="w-5 h-5" />} label="探索清單" sub="Wish Places" active={currentPage === 'places'} color="teal" />
          </div>

          {tripId && (
            <div className="mt-4 pt-4 border-t border-[var(--color-border)] space-y-1">
              <TripSettingsEntry tripId={String(tripId)} />
              <p className="text-[11px] font-bold text-[var(--color-ink-muted)] uppercase tracking-[0.2em] mb-3 px-4">CURRENT TRIP</p>
              <NavLink href={`/trip/${tripId}`} onClick={onClose} icon={<Map className="w-5 h-5" />} label="行程細節" sub="Itinerary" active={currentPage === 'itinerary'} color="blue" />
              <NavLink href={`/trip/${tripId}/plan`} onClick={onClose} icon={<LayoutDashboard className="w-5 h-5" />} label="行程規劃" sub="Planning Mode" active={currentPage === 'plan'} color="indigo" />
              <NavLink href={`/trip/${tripId}/memo`} onClick={onClose} icon={<FileText className="w-5 h-5" />} label="注意事項" sub="Memo" active={currentPage === 'memo'} color="rose" />
              <NavLink href={`/trip/${tripId}/journal`} onClick={onClose} icon={<Book className="w-5 h-5" />} label="每日日記" sub="Journal" active={currentPage === 'journal'} color="amber" />
              <NavLink href={`/trip/${tripId}/expense`} onClick={onClose} icon={<DollarSign className="w-5 h-5" />} label="支出結算" sub="Settlement" active={currentPage === 'expense'} color="emerald" />
              <NavLink href={`/trip/${tripId}/photos`} onClick={onClose} icon={<Camera className="w-5 h-5" />} label="照片紀錄" sub="Gallery" active={currentPage === 'photos'} color="amber" />
            </div>
          )}
        </nav>

        <div className="lg:hidden px-4 py-3 border-t border-[var(--color-border)]">
          <p className="text-xs font-bold text-ink-muted mb-2">主題</p>
          <ThemeOptions compact />
        </div>

        <div className="px-4 py-3 border-t border-[var(--color-border)]">
          <AuthStatus onNavigate={onClose} />
        </div>

        <div className="p-6 pt-3 border-t border-[var(--color-border)]">
          <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--color-ink-muted)' }}>Trip Record App</p>
          <p className="text-[11px] font-mono mt-1" style={{ color: 'var(--color-ink-muted)' }}>v0.4.0 — {APP_THEMES.find(option => option.id === theme)?.label}</p>
        </div>
      </div>
    </>
  );
}

// ===== Nav Link subcomponent =====
function NavLink({ href, onClick, icon, label, sub, active }: {
  href: string; onClick: () => void; icon: React.ReactNode; label: string; sub: string;
  active: boolean; color?: string;
}) {
  return (
    <TransitionLink href={href} onClick={onClick}
      className={`flex items-center gap-3 py-3.5 px-4 rounded-2xl transition-all duration-300 group ${
        active
          ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary-strong)] shadow-sm'
          : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-bg-page)] hover:text-[var(--color-ink)]'
      }`}
    >
      <span className="flex-shrink-0 group-hover:scale-110 transition-transform">{icon}</span>
      <div>
        <span className="text-sm font-bold block">{label}</span>
        <span className="text-[11px] font-medium">{sub}</span>
      </div>
    </TransitionLink>
  );
}