import test from 'node:test';
import assert from 'node:assert/strict';
import { experienceNow } from './uiux-clock.ts';
const input={layer:'u',today:'2035-01-10',nodeEnv:'development',api:'http://127.0.0.1:55721'};
test('u clock holds a valid calendar date only on local non-production u',()=>{
 assert.equal(experienceNow(input).toISOString(),'2035-01-10T01:00:00.000Z');
 for(const patch of [{nodeEnv:'production'},{layer:'c'},{layer:undefined},{api:'https://example.supabase.co'},{today:'2035-02-30'},{today:'2035-1-10'}]){
  const before=Date.now();const date=experienceNow({...input,...patch});assert.ok(date.getTime()>=before && date.getTime()<=Date.now());
 }
});
