export function loopback(base) {
 const url=new URL(base);
 if(url.protocol!=='http:' || url.hostname!=='127.0.0.1' || !url.port || ['3000','3200','55621','55622'].includes(url.port) || url.pathname!=='/' || url.username || url.password || url.search || url.hash) throw new Error('TEST_LOOPBACK_ONLY');
 return url;
}
export function httpClient(base,token) {
 const url=new URL('/api/ai/v1/operations',loopback(base));
 return {async call(operation,input={}) {
  const response=await fetch(url,{method:'POST',redirect:'error',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({operation,input})});
  return {result:await response.json(),requestId:response.headers.get('x-request-id')};
 },close:async()=>{}};
}
