import { authorizationFailure } from '@/features/auth/authorizationFailure';

export function QueryError({ error, message, onRetry }: { error?: unknown; message: string; onRetry?: () => void }) {
  return <div role="alert" aria-label="載入錯誤" className="m-6 rounded-xl border border-[var(--color-border)] bg-surface p-6 text-[var(--color-ink)]">
    <p>{authorizationFailure(error) === 'maintenance' ? '服務維護中，請稍後再試' : message}</p>
    {onRetry && <button type="button" onClick={onRetry} className="mt-3 rounded-lg bg-[var(--color-primary)] px-4 py-2 font-bold text-on-primary">重試</button>}
  </div>;
}
export default QueryError;
