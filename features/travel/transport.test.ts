import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeSummary,transportLabel,knownTransport,itineraryTransport,type RouteLeg} from './transport.ts';
import {parseVertical} from '../itinerary/spreadsheet.ts';
test('B12 collapsed total includes walk, waits, trains and transfers in order',()=>{
 const legs:RouteLeg[]=[{mode:'walk',minutes:5,timing:'estimate'},{mode:'train',minutes:25,timing:'timetable'},{mode:'transfer',minutes:7,timing:'estimate'},{mode:'train',minutes:30,timing:'timetable'},{mode:'wait',minutes:3,timing:'unknown'}];
 assert.deepEqual(routeSummary(legs),{minutes:70,transfers:1});assert.deepEqual(routeSummary(legs.toReversed()),routeSummary(legs));
 assert.deepEqual(routeSummary([...legs,{mode:'walk',minutes:null,timing:'unknown'}]),{minutes:null,transfers:1});
 assert.deepEqual(routeSummary([]),{minutes:null,transfers:0});
 assert.equal(routeSummary([{mode:'walk',minutes:0,timing:'estimate'}]).minutes,0);
});
test('B12 unselected and unknown modes never imply motorcycle, including Korean import',()=>{
 for(const mode of ['',null,undefined,'unknown','spaceship']){assert.equal(transportLabel(mode),'交通未定');assert.equal(itineraryTransport(mode),'交通未定');}
 assert.equal(knownTransport('spaceship'),'unknown');assert.equal(transportLabel('motorcycle'),'機車');
 assert.equal(itineraryTransport('機車'),'機車');
 const parsed=parseVertical([['地點','交通'],['서울역',''],['부산역','unrecognized'],['合成車站','機車']]);
 assert.deepEqual(parsed.map(r=>r.transport_type),['交通未定','交通未定','機車']);
});
