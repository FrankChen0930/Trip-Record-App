'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Camera, DownloadCloud, Ellipsis, FileInput, History, NotebookPen, Route } from 'lucide-react';
import Modal from './Modal';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import { AI_IMPORT, RECYCLE_BIN } from '@/lib/featureFlags';

export default function TripMore({ tripId, onSpreadsheet }: { tripId: string; onSpreadsheet: () => void }) {
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!opened) return;
    const back = () => setOpened(false);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [opened]);
  const close = () => {
    setOpened(false);
    if (window.history.state?.tripMore) window.history.back();
  };
  const leave = () => {
    const state = { ...window.history.state };
    delete state.tripMore;
    window.history.replaceState(state, '');
    setOpened(false);
  };
  const links = [
    { route: 'plan', label: '規劃', icon: Route },
    { route: 'photos', label: '照片', icon: Camera },
    { route: 'journal', label: '日記', icon: BookOpen },
    { route: 'memo', label: '注意事項', icon: NotebookPen },
    ...(AI_IMPORT ? [{ route: 'import', label: 'AI 匯入', icon: FileInput }] : []),
    ...(RECYCLE_BIN ? [{ route: 'recycle', label: '回收桶與版本', icon: History }] : []),
  ];
  return <>
    <button ref={trigger} className="ui-btn ui-btn-soft trip-more-trigger" aria-haspopup="dialog" aria-expanded={opened} onClick={() => {
      window.history.pushState({ ...window.history.state, tripMore: true }, '');
      setOpened(true);
    }}><Ellipsis aria-hidden="true" />更多</button>
    <Modal isOpen={opened} onClose={close} title="更多">
      <nav className="trip-more-links" aria-label="旅程更多功能">
        {links.map(({ route, label, icon: Icon }) => <TransitionLink key={route} href={`/trip/${tripId}/${route}`} replace onClick={leave}>
          <Icon aria-hidden="true" /><span>{label}</span>
        </TransitionLink>)}
        <button onClick={() => { close(); onSpreadsheet(); }}><DownloadCloud aria-hidden="true" /><span>匯入試算表</span></button>
      </nav>
    </Modal>
  </>;
}
