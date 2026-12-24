import { authorizationFailure } from '@/features/auth/authorizationFailure';

export default function QueryError({ error, message }: { error: unknown; message: string }) {
  return <p role="alert" className="p-4">{authorizationFailure(error) === 'maintenance' ? '服務維護中，請稍後再試' : message}</p>;
}
