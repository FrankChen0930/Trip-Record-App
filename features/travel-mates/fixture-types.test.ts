import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {resolve} from 'node:path';

test('offline UI fixture passes strict semantic checks with the production tsconfig',()=>{
 const configPath=resolve('tsconfig.json');
 const config=ts.readConfigFile(configPath,ts.sys.readFile);
 assert.equal(config.error,undefined);
 const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,resolve('.'));
 const fixture=resolve('tests/fixtures/travel-mates-ui.tsx');
 const program=ts.createProgram([fixture,resolve('env.check.d.ts')],{...parsed.options,incremental:false,noEmit:true});
 const diagnostics=ts.getPreEmitDiagnostics(program).filter(d=>d.file?.fileName===fixture);
 assert.deepEqual(diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')),[]);
});
