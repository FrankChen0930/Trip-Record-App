import test from 'node:test';
import assert from 'node:assert/strict';
import { durationMs, timingSettingsSafe, timingSettingsSQL } from './ab-read-timing.mjs';

function settings(value = '10s', source = 'configuration file', timeout = '8s') {
 return [
  {name:'statement_timeout', value:timeout, source:'session'},
  {name:'auto_explain.log_min_duration', value, source},
  {name:'auto_explain.log_analyze', value:'off', source:'default'},
  {name:'auto_explain.log_nested_statements', value:'off', source:'default'},
 ];
}

test('duration parsing handles bare milliseconds and ms/s/min without partial parsing', () => {
 for (const [value, expected] of [['10000',10000],['8000ms',8000],['8s',8000],['0.2min',12000],[' 10 ms ',10],['-1',-1]]) {
  assert.equal(durationMs(value),expected,value);
 }
 for (const value of [null,undefined,8000,'','Infinity','NaN','10seconds','8s junk','1e4','8m','0x2000']) {
  assert.equal(durationMs(value),null,String(value));
 }
});

test('timing accepts unset/disabled tracing and server thresholds strictly beyond 8 seconds', () => {
 assert.equal(timingSettingsSafe(settings(null,null)),true);
 for (const source of ['configuration file','default']) {
  for (const value of ['-1','10000','10000ms','10s','0.2min','8001ms']) {
   assert.equal(timingSettingsSafe(settings(value,source)),true,`${source}: ${value}`);
  }
 }
 const unset = settings(null,null);
 unset[2].value = null; unset[2].source = null;
 unset[3].value = null; unset[3].source = null;
 assert.equal(timingSettingsSafe(unset),true);
});

test('timing refuses every non-server threshold source, including disabled overrides', () => {
 for (const source of ['session','user','database','database user','client','override','command line','environment variable',null,undefined,'unknown']) {
  for (const value of ['10s','-1']) {
   const rows = settings(value); rows[1].source = source;
   assert.equal(timingSettingsSafe(rows),false,`${source}: ${value}`);
  }
 }
 assert.equal(timingSettingsSafe(settings(null,'session')),false);
});

test('timing refuses firing thresholds, unknown durations, and changed timeout bounds', () => {
 for (const value of ['0','1ms','7999','8000','8s','0.1min','-2','bad',undefined]) {
  const rows = settings(); rows[1].value = value;
  assert.equal(timingSettingsSafe(rows),false,String(value));
 }
 for (const timeout of ['0','4s','9s','10s','-1',null,'unknown']) {
  assert.equal(timingSettingsSafe(settings('10s','configuration file',timeout)),false,String(timeout));
 }
 for (const timeout of ['8000','8000ms','8s']) {
  assert.equal(timingSettingsSafe(settings('10s','configuration file',timeout)),true);
 }
});

test('timing refuses analyze or nested instrumentation even if logging is disabled', () => {
 for (const index of [2,3]) {
  for (const source of ['session','user','database','configuration file','default']) {
   for (const threshold of [null,'-1','10s']) {
    const rows = settings(threshold,threshold === null ? null : 'configuration file');
    rows[index] = {...rows[index],value:'on',source};
    assert.equal(timingSettingsSafe(rows),false,`${index}: ${source}, ${threshold}`);
   }
  }
  const rows = settings(); rows[index].value = 'unknown';
  assert.equal(timingSettingsSafe(rows),false);
 }
});

test('timing fails closed for missing/duplicate settings and queries effective value plus source', () => {
 assert.equal(timingSettingsSafe([]),false);
 assert.equal(timingSettingsSafe(settings().slice(0,3)),false);
 assert.equal(timingSettingsSafe([...settings(),settings()[0]]),false);
 const duplicate = settings(); duplicate[3] = duplicate[2];
 assert.equal(timingSettingsSafe(duplicate),false);
 assert.match(timingSettingsSQL,/current_setting\(wanted.name, true\)/);
 assert.match(timingSettingsSQL,/left join pg_settings settings on settings.name = wanted.name/);
});
