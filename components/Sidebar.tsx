'use client';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import { ThemeOptions } from '@/components/ThemeSwitcher';
import { useEffect, useRef } from 'react';
import { travelEnabled } from '@/features/travel/api';
import { useParams, usePathname } from 'next/navigation';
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
  const closeHandler = useRef(onClose);
  useEffect(() => { closeHandler.current = onClose; }, [onClose]);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const targets = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input, select, [tabindex="0"]') ?? []).filter(node => node.getClientRects().length > 0);
    targets()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeHandler.current(); }
      if (event.key !== 'Tab') return;
      const nodes = targets();
      const first = nodes[0], last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [isOpen]);
  const params = useParams();
  const tripId = params?.id;
  return (
    <>
      <style>{`body:has([data-trip-sidebar]) .theme-switcher { display: none; }`}</style>
      <div
        className={`fixed inset-0 bg-[var(--color-overlay)] backdrop-blur-sm z-[599] transition-opacity duration-150 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />
      <div
        ref={panel}
        data-trip-sidebar
        role="dialog"
        aria-modal={isOpen || undefined}
        aria-label="旅程選單"
        className={`fixed inset-y-0 left-0 w-72 bg-surface/95 backdrop-blur-xl z-[600] transition-transform duration-200 flex flex-col ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full shadow-none'}`}
        inert={!isOpen}
        aria-hidden={!isOpen || undefined}
      >
        <div className="p-8 pb-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xl font-black tracking-tighter" style={{ color: 'var(--color-ink)' }}>旅程</h2>
            <button
              aria-label="關閉選單"
              onClick={onClose}
              className="w-11 h-11 flex items-center justify-center rounded-xl hover:bg-[var(--color-bg-page)] transition-colors"
              style={{ color: 'var(--color-ink-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav className="flex-1 px-4 space-y-1 overflow-y-auto">
          <NavLink
            href="/"
            onClick={onClose}
            icon={<Home className="w-5 h-5" />}
            label="旅程存檔"
            active={currentPage === 'itinerary' && !tripId}
          />

          <div className="mt-4 pt-4 border-t border-[var(--color-border)] space-y-1">
            <p className="px-4 py-2 text-sm font-bold">管理</p>
            <NavLink
              href="/groups"
              onClick={onClose}
              icon={<Tags className="w-5 h-5" />}
              label="身分組"
              active={currentPage === 'groups'}
              color="blue"
            />
            <NavLink
              href="/members"
              onClick={onClose}
              icon={<Users className="w-5 h-5" />}
              label="成員名冊"
              active={currentPage === 'members'}
              color="violet"
            />
            <NavLink
              href="/places"
              onClick={onClose}
              icon={<Compass className="w-5 h-5" />}
              label="探索清單"
              active={currentPage === 'places'}
              color="teal"
            />
          </div>

          {tripId && (
            <div className="mt-4 pt-4 border-t border-[var(--color-border)] space-y-1">
              <p className="text-[11px] font-bold text-[var(--color-ink-muted)] uppercase tracking-[0.2em] mb-3 px-4">目前旅程</p>
              <NavLink
                href={`/trip/${tripId}`}
                onClick={onClose}
                icon={<Map className="w-5 h-5" />}
                label="行程細節"
                active={currentPage === 'itinerary'}
                color="blue"
              />
              <NavLink
                href={`/trip/${tripId}/plan`}
                onClick={onClose}
                icon={<LayoutDashboard className="w-5 h-5" />}
                label="行程規劃"
                active={currentPage === 'plan'}
                color="indigo"
              />
              <NavLink
                href={`/trip/${tripId}/memo`}
                onClick={onClose}
                icon={<FileText className="w-5 h-5" />}
                label="注意事項"
                active={currentPage === 'memo'}
                color="rose"
              />
              <NavLink
                href={`/trip/${tripId}/journal`}
                onClick={onClose}
                icon={<Book className="w-5 h-5" />}
                label="每日日記"
                active={currentPage === 'journal'}
                color="amber"
              />
              <NavLink
                href={`/trip/${tripId}/expense`}
                onClick={onClose}
                icon={<DollarSign className="w-5 h-5" />}
                label="支出結算"
                active={currentPage === 'expense'}
                color="emerald"
              />
              <NavLink
                href={`/trip/${tripId}/photos`}
                onClick={onClose}
                icon={<Camera className="w-5 h-5" />}
                label="照片紀錄"
                active={currentPage === 'photos'}
                color="amber"
              />
              {travelEnabled && <NavLink
                href={`/trip/${tripId}/wallet`}
                onClick={onClose}
                icon={<Book className="w-5 h-5" />}
                label="旅行票夾"
                active={currentPage === 'wallet'}
              />}
              <p className="px-4 pt-4 text-sm font-bold">更多</p>
              <NavLink href={`/trip/${tripId}/mates`} onClick={onClose} icon={<Users className="w-5 h-5" />} active={false} label="旅伴管理" />
              <NavLink href={`/trip/${tripId}/activity`} onClick={onClose} icon={<FileText className="w-5 h-5" />} active={false} label="操作紀錄" />
              <NavLink href={`/trip/${tripId}/data`} onClick={onClose} icon={<FileText className="w-5 h-5" />} active={false} label="進階資料管理" />
              <TripSettingsEntry tripId={String(tripId)} />
            </div>
          )}
        </nav>

        <div className="px-4 py-3 border-t border-[var(--color-border)]">
          <p className="text-xs font-bold text-ink-muted mb-2">主題</p>
          <ThemeOptions compact />
        </div>

        <div className="px-4 py-3 border-t border-[var(--color-border)]">
          <NavLink href="/settings" onClick={onClose} icon={<Users className="w-5 h-5" />} active={false} label="帳號設定" />
          <AuthStatus onNavigate={onClose} />
        </div>

      </div>
    </>
  );
}
// ===== Nav Link subcomponent =====
function NavLink({ href, onClick, icon, label, active }: {
  href: string; onClick: () => void; icon: React.ReactNode; label: string;
  active: boolean; color?: string;
}) {
  const pathname = usePathname();
  active = pathname === href;
  return (
    <TransitionLink
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 py-3.5 px-4 rounded-2xl transition-all duration-150 group ${active
          ? 'bg-[var(--color-primary-soft)] text-[var(--color-ink)] shadow-sm'
          : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-bg-page)] hover:text-[var(--color-ink)]'
        }`}
    >
      <span aria-hidden="true" className="flex-shrink-0">{icon}</span>
      <div>
        <span className="text-sm font-bold block">{label}</span>
      </div>
    </TransitionLink>
  );
}