'use client';

import { useEffect, useState, createContext, useContext, useCallback, useRef } from 'react';
import { CircleHelp, Trash2 } from 'lucide-react';

interface ConfirmOptions {
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface ConfirmContextType {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextType>({
  confirm: () => Promise.resolve(false)
});
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{
    isOpen: boolean;
    options: ConfirmOptions;
    resolve: ((value: boolean) => void) | null;
  }>({
    isOpen: false,
    options: { message: '' },
    resolve: null,
  });

  const [isAnimating, setIsAnimating] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const animTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      opener.current = document.activeElement as HTMLElement | null;
      setIsAnimating(false);
      setState({ isOpen: true, options, resolve });
    });
  }, []);

  useEffect(() => {
    if (state.isOpen) {
      // Use double rAF to ensure the DOM has painted before triggering animation
      clearTimeout(animTimer.current);
      animTimer.current = setTimeout(() => {
        setIsAnimating(true);
      }, 30);
    }
    return () => clearTimeout(animTimer.current);
  }, [state.isOpen]);

  const handleResponse = useCallback((value: boolean) => {
    setIsAnimating(false);
    setTimeout(() => {
      state.resolve?.(value);
      setState(prev => ({ ...prev, isOpen: false, resolve: null }));
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    }, 160);
  }, [state]);

  useEffect(() => {
    if (!state.isOpen) return;
    // The safe choice starts focused, so Enter never deletes by accident.
    cancel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); handleResponse(false); return; }
      if (event.key !== 'Tab') return;
      event.preventDefault();
      const buttons = [...cancel.current?.parentElement?.querySelectorAll('button') ?? []];
      buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1) % buttons.length]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [state.isOpen, handleResponse]);

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {state.isOpen && (
        <div
          className={`confirm-overlay ${isAnimating ? 'confirm-overlay-visible' : ''}`}
          onClick={() => handleResponse(false)}
        >
          <div
            role="alertdialog" aria-modal="true" aria-describedby="confirm-message"
            className={`confirm-dialog ${isAnimating ? 'confirm-dialog-visible' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-icon-wrapper">
              <span className="ui-bubble mx-auto" data-tint={state.options.danger ? 'f' : 'a'} aria-hidden="true">{state.options.danger ? <Trash2 /> : <CircleHelp />}</span>
            </div>
            <p id="confirm-message" className="confirm-message">{state.options.message}</p>
            <div className="confirm-actions">
              <button ref={cancel} onClick={() => handleResponse(false)} className="confirm-cancel">
                {state.options.cancelText || '取消'}
              </button>
              <button
                onClick={() => handleResponse(true)}
                className={`confirm-ok ${state.options.danger ? 'confirm-danger' : ''}`}
              >
                {state.options.confirmText || '確認'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
