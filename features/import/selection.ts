/** Every successful preview starts a new selection, even for the same request/hash. */
export function previewSelection(entry: 'conversation' | 'advanced', confirmableRefs: readonly string[]): string[] {
  return entry === 'conversation' ? [] : [...confirmableRefs];
}

export function toggleSelection(selected: readonly string[], confirmableRefs: readonly string[], ref: string, checked: boolean): string[] {
  const next = selected.filter(value => confirmableRefs.includes(value) && value !== ref);
  return checked && confirmableRefs.includes(ref) ? [...next, ref] : next;
}
