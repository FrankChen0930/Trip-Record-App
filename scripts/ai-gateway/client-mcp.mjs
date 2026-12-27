import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { refusal } from './auth.mjs';
import { loopback } from './client-http.mjs';
export async function mcpClient(base,token) {
 let requestId;
 const client=new Client({name:'claude-local-test-client',version:'0.1.0'});
 const transport=new StreamableHTTPClientTransport(new URL('/mcp',loopback(base)),{
  requestInit:{headers:{authorization:`Bearer ${token}`}},reconnectionOptions:{maxRetries:0},
  fetch:async(url,options)=>{const response=await fetch(url,{...options,redirect:'error'});requestId=response.headers.get('x-request-id');return response;},
 });
 try {await client.connect(transport);} catch(e) {await client.close();throw e;}
 return {
  async listTools(){return client.listTools();},
  async call(operation,input={}) {
   try {
   const response=await client.callTool({name:operation,arguments:input});
   return {result:JSON.parse(response.content[0].text),requestId};
   } catch(e) {if([401,403].includes(e.code)) return {result:refusal(e.code===401?'INVALID_SESSION':'FORBIDDEN',e.code),requestId};throw e;}
  },
  close:()=>client.close(),
 };
}
