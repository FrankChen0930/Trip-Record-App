'use client';

import { useEffect, useState, useCallback, createContext, useContext } from 'react';
import { Check, Info, TriangleAlert, X } from 'lucide-react';

// ===== Toast 型別 =====
interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
  duration?: number;
  action?: ToastAction;
}
/** Offer only when the change can really be reversed. Runs at most once. */
export interface ToastAction { label: string; run: () => void }

interface ToastContextType {
  toast: (message: string, type?: ToastItem['type'], duration?: number, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType>({ toast: () => {} });
export const useToast = () => useContext(ToastContext);

// ===== Toast Provider =====
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: ToastItem['type'] = 'info', duration = 3000, action?: ToastAction) => {
    const id = Math.random().toString(36).substring(2);
    setToasts(prev => [...prev, { id, message, type, duration, action }]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toast-container" role="region" aria-label="操作通知" aria-live="polite">
        {toasts.map((t) => (
          <ToastBubble key={t.id} item={t} onRemove={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ===== 單一 Toast 氣泡 =====
function ToastBubble({ item, onRemove }: { item: ToastItem; onRemove: (id: string) => void }) {
  const [isVisible, setIsVisible] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setIsVisible(true));
    const timer = setTimeout(() => {
      setIsLeaving(true);
      setTimeout(() => onRemove(item.id), 180);
    }, item.duration || 3000);
    return () => clearTimeout(timer);
  }, [item, onRemove]);

  const icons = { success: Check, error: X, info: Info, warning: TriangleAlert };
  const Icon = icons[item.type];
  const leave = () => { setIsLeaving(true); setTimeout(() => onRemove(item.id), 180); };

  const colors: Record<string, string> = {
    success: 'toast-success',
    error: 'toast-error',
    info: 'toast-info',
    warning: 'toast-warning'
  };

  return (
    <div className={`toast-bubble ${colors[item.type]} ${isVisible && !isLeaving ? 'toast-enter' : ''} ${isLeaving ? 'toast-leave' : ''}`}>
      <span className="toast-icon" aria-hidden="true"><Icon /></span>
      <span className="toast-message">{item.message}</span>
      {item.action && <button type="button" className="toast-action" disabled={isLeaving} onClick={() => { item.action!.run(); leave(); }}>{item.action.label}</button>}
      <button type="button" aria-label="關閉通知" onClick={leave} className="toast-close"><X aria-hidden="true" size={16} /></button>
    </div>
  );
}
