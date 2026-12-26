import { authorizationFailure } from '@/features/auth/authorizationFailure';
import { Button, Notice } from '@/components/ui';
import { RotateCw } from 'lucide-react';

export function QueryError({ error, message, onRetry }: { error?: unknown; message: string; onRetry?: () => void }) {
  return (
    <Notice
      tone="danger"
      role="alert"
      aria-label="載入錯誤"
      className="m-4">
      <p>{authorizationFailure(error) === 'maintenance' ? '服務維護中，請稍後再試' : message}</p>
      {onRetry && <Button
        variant="secondary"
        icon={<RotateCw aria-hidden="true" />}
        onClick={onRetry}
        className="mt-3">重試</Button>}
    </Notice>
  );
}
export default QueryError;
