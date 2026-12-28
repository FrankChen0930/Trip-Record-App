import { isDeepStrictEqual } from 'node:util';

// Fixed catalog names and counts only: never log rows, SQL, or private identifiers.
export function snapshotDifference(actual,expected) {
 const keys=[];
 for(const key of ['columns','constraints','policies','acl','routines','extensions','publication']) {
  if(!isDeepStrictEqual(actual.catalog?.[key],expected.catalog?.[key])) keys.push(`catalog.${key}`);
 }
 const changed=(a,b)=>[...new Set([...Object.keys(a??{}),...Object.keys(b??{})])].filter(key=>!isDeepStrictEqual(a?.[key],b?.[key])).length;
 const tableRows=snapshot=>Object.fromEntries(Object.entries(snapshot).filter(([key])=>!['catalog','sequences'].includes(key)));
 const tables=changed(tableRows(actual),tableRows(expected)),sequences=changed(actual.sequences,expected.sequences);
 if(tables)keys.push(`table_rows:${tables}`);
 if(sequences)keys.push(`sequences:${sequences}`);
 return keys.length?`RESTORE_SNAPSHOT_DIFFER keys=${keys.join(',')}`:'';
}
