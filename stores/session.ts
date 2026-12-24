import { create } from 'zustand';
import type { Member } from '@/lib/types';
// Memory only. Identity is installed by AuthBridge after session verification.
export const useSessionStore = create<{ member: Member | null; setMember: (member: Member | null) => void }>(set => ({
  member: null, setMember: member => set({ member }),
}));
