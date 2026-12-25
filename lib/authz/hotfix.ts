/** Frozen compatibility decision from API_SECURITY_MATRIX, separate from Phase1 permissions. */
export function hotfixTripAllowed(facts: { exists: boolean; admin: boolean; hasGroup: boolean; memberOfGroup: boolean }): boolean {
  return facts.exists && (facts.admin || facts.hasGroup && facts.memberOfGroup);
}
