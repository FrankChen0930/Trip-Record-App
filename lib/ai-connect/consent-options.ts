/** State sent by the first consent button, with no intermediate apply action. */
export function defaultConsent(operations: readonly string[]) {
 return {tripIds:[] as string[],operations:[...operations],grantMode:'accessible' as const,excludedTripIds:[] as string[],writeMode:'direct' as const};
}
export function consentDisabledReason(busy:boolean,operations:readonly string[],mode:string,trips:readonly string[]) {
 if(busy) return '正在連接，請稍候。';
 if(!operations.length) return '請至少保留一項操作；若沒有可用操作，請稍後重試。';
 if(mode==='trips' && !trips.length) return '請選擇至少一趟旅程，或改為目前及未來可存取的旅程。';
 return '';
}
