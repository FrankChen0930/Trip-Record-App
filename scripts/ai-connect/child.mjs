/** Coordinator test transport process; never imported by Next route. No fixture controls. */
import { serve } from './http.mjs';
import { configuredResolver } from '../../lib/ai-connect/runtime.ts';
let server,resolver,closing=false;
async function close() {
 if(closing) return;closing=true;
 if(server) await server.close();if(resolver?.close) await resolver.close();
 if(process.connected) process.disconnect();
}
process.once('message',async config=>{
 try {
  resolver=configuredResolver(config);server=await serve(resolver);
  process.send({ready:true,url:server.url});
 } catch {process.send({ready:false});process.exitCode=1;await close();}
});
process.on('message',async message=>{if(message==='stop') await close();});
// A killed coordinator must not leave an orphan HTTP listener or pool.
process.on('disconnect',()=>{void close();});
