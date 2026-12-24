import { useSessionStore } from '@/stores/session';
export function useCurrentMember() {
  const me = useSessionStore(state => state.member);
  return { me, isAdmin: me?.role === 'admin', myId: me?.id ?? null };
}
