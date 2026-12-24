// Keep creation and editing aligned with trip group RLS.
export function tripGroupSelection(isAdmin: boolean, groupIds: string[], selected: string | null): string | null {
  if (isAdmin) return selected;
  return selected && groupIds.includes(selected) ? selected : groupIds[0] ?? null;
}
