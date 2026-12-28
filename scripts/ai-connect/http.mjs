/** Test harness transport only. Uses the actual deployable handler module, never old gateway. */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readOnlyHandler } from '../../lib/ai-connect/handler.ts';
export async function serve(resolver,{enabled=true}={}) {
 let handler;
 const server=createServer(async(req,res)=>{
  try {
   const url=`http://127.0.0.1:${server.address().port}${req.url}`;
   const options={method:req.method,headers:req.headers};
   if(!['GET','HEAD'].includes(req.method)) {options.body=req;options.duplex='half';}
   const response=await handler(new Request(url,options));
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end();}
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const host=`127.0.0.1:${server.address().port}`;
 handler=readOnlyHandler({enabled,hosts:[host],resolver});
 return {url:`http://${host}/api/ai/v1/operations`,close:()=>new Promise((resolve,reject)=>{server.closeAllConnections();server.close(e=>e?reject(e):resolve());})};
}
export async function readHttp(url,token,body={operation:'list_trips',input:{}}) {
 const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify(body),redirect:'error'});
 return {status:response.status,body:await response.json()};
}
