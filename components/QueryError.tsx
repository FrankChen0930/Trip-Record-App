export function QueryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div role="alert" aria-label="載入錯誤" className="m-6 rounded-xl border border-[var(--color-border)] bg-surface p-6 text-[var(--color-ink)]">
    <p>{message}</p>
    <button type="button" onClick={onRetry} className="mt-3 rounded-lg bg-[var(--color-primary)] px-4 py-2 font-bold text-on-primary">重試</button>
  </div>;
}
