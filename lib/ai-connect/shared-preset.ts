export const collaborationOperations=['list_trips','get_itinerary','get_shared_summary','propose_shared_update'] as const;
export function collaborationPreset(tripId:string) {
 return {tripIds:[tripId],operations:[...collaborationOperations],grantMode:'trips' as const,excludedTripIds:[]};
}
export function isCollaborationPreset(value:{tripIds:unknown;operations:unknown;grantMode:unknown;excludedTripIds:unknown}) {
 return Array.isArray(value.tripIds) && value.tripIds.length===1 && typeof value.tripIds[0]==='string' &&
 value.grantMode==='trips' && Array.isArray(value.excludedTripIds) && !value.excludedTripIds.length &&
 Array.isArray(value.operations) && value.operations.length===4 && new Set(value.operations).size===4 &&
 collaborationOperations.every(o=>(value.operations as unknown[]).includes(o));
}
