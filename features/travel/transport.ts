import { transportModes, type TransportMode } from '../../lib/domain/travel.ts';
export const transportLabels: Record<TransportMode | 'wait' | 'transfer', string> = {walk:'步行',metro:'捷運／地鐵',bus:'公車',taxi:'計程車',ride_hail:'叫車',car:'自駕',motorcycle:'機車',bicycle:'單車',airport_express:'機場快線',train:'列車',high_speed_rail:'高鐵',coach:'客運',ferry:'渡輪',charter:'包車',rental:'租車',unknown:'交通未定',wait:'等候',transfer:'轉乘'};
export interface RouteLeg {
 mode: TransportMode | 'wait' | 'transfer'; minutes: number | null;
 timing: 'estimate' | 'timetable' | 'unknown'; verifiedOn?: string;
 operator?: string; route?: string; service?: string; from?: string; to?: string; platform?: string; exit?: string;
}
export function routeSummary(legs: readonly RouteLeg[]) {
 return {minutes:legs.length && legs.every(l=>l.minutes!==null&&Number.isInteger(l.minutes)&&l.minutes>=0)?legs.reduce((sum,l)=>sum+l.minutes!,0):null,transfers:legs.filter(l=>l.mode==='transfer').length};
}
export function transportLabel(mode: string | null | undefined) {return mode && Object.hasOwn(transportLabels,mode) ? transportLabels[mode as keyof typeof transportLabels] : '交通未定';}
export function knownTransport(mode:string):TransportMode {return (transportModes as readonly string[]).includes(mode)?mode as TransportMode:'unknown';}
export function itineraryTransport(mode:string|null|undefined) {
 return mode && ['機車','汽車','火車','高鐵','步行','捷運／地鐵','公車','計程車','單車','大眾運輸','其他'].includes(mode)?mode:'交通未定';
}
