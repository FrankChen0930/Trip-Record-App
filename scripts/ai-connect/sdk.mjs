/** Test-only SDK in-memory transport. Uses a separate persistent grant through actual HTTP handler.
 * This is not an external /mcp endpoint and does not change the App MCP denial. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readHttp } from './http.mjs';
export async function sdkRead(url,token) {
 const server=new McpServer({name:'synthetic-read-connection',version:'1.0.0'});
 server.registerTool('list_trips',{description:'合成唯讀連線測試',inputSchema:{},annotations:{readOnlyHint:true}},async()=>{
  const {body}=await readHttp(url,token);return {content:[{type:'text',text:JSON.stringify(body)}],isError:!body.ok};
 });
 const client=new Client({name:'synthetic-local-client',version:'1.0.0'});
 const [ct,st]=InMemoryTransport.createLinkedPair();
 try {
  await server.connect(st);await client.connect(ct);
  const tools=await client.listTools();if(tools.tools.length!==1 || tools.tools[0].name!=='list_trips') throw new Error('SDK_TOOL_BOUNDARY');
  const result=await client.callTool({name:'list_trips',arguments:{}});
  return JSON.parse(result.content[0].text);
 } finally {await client.close();await server.close();}
}
