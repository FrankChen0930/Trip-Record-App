import { chromium, devices } from 'playwright';
import { createServer } from 'node:net';
import { startE2EServer } from '../dev/start-e2e-server.mjs';
import { removeIdleWorkspace } from '../dev/isolated-workspace.mjs';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';
import { actors, installDemoSession, type Actor, banner } from './session.ts';

export async function launchDemo({headless=false,mobile=false,as='alpha' as Actor}={}) {
  if (!Object.hasOwn(actors,as)) throw new Error('請使用 --as alpha|beta|guest|outsider');
  if (!headless && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('無法啟動模擬模式：找不到 DISPLAY／WAYLAND_DISPLAY，請先啟用 WSLg 圖形顯示。');
  const port = await new Promise<number>((resolve,reject)=>{const s=createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const address=s.address();if(!address||typeof address==='string')return reject(new Error('無法配置本機埠'));s.close(()=>resolve(address.port));});});
  let stopServer: ((signal?:string)=>void)|undefined;
  let serverError: unknown;
  let exited=false;
  const server=startE2EServer(String(port),'demo-mock',{onSpawn:(stop:(signal?:string)=>void)=>{stopServer=stop;}}).then(code=>{exited=true;if(code)serverError=new Error(`模擬伺服器結束：${code}`);},error=>{exited=true;serverError=error;});
  let browser: Awaited<ReturnType<typeof chromium.launch>>|undefined;
  let closing: Promise<void>|undefined;
  const close=()=>closing??=(async()=>{
    try { await browser?.close(); }
    finally {
      stopServer?.();
      const force=setTimeout(()=>stopServer?.('SIGKILL'),5000);
      try { await server; } finally { clearTimeout(force); removeIdleWorkspace(process.cwd(),'demo-mock'); }
    }
  })();
  const onSignal=()=>{void close();};
  process.once('SIGINT',onSignal); process.once('SIGTERM',onSignal);
  const cleanup=async()=>{try {await close();}finally{process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);}};
  void server.then(()=>{if(browser&&!closing)void cleanup();});
  try {
    const baseURL=`http://127.0.0.1:${port}`;
    const deadline=Date.now()+180000;
    while(true) {
      if(exited)throw serverError??new Error('模擬伺服器已停止');
      if(closing)throw new Error('模擬模式已停止');
      try { const response=await fetch(baseURL,{signal:AbortSignal.timeout(2000),redirect:'error'});await response.body?.cancel();if(response.ok)break;}catch{}
      if(Date.now()>deadline)throw new Error('模擬伺服器啟動逾時');
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    const env={...isolatedEnv(process.env),...Object.fromEntries(['DISPLAY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR','LD_LIBRARY_PATH'].filter(key=>process.env[key]).map(key=>[key,process.env[key]!]))};
    browser=await chromium.launch({headless,env,args:['--disable-background-networking','--disable-component-update','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
    if(closing||exited) { await browser.close(); throw new Error('模擬模式已停止'); }
    const context=await browser.newContext({...devices[mobile?'iPhone 14':'Desktop Chrome'],serviceWorkers:'block',acceptDownloads:false});
    const page=await context.newPage();
    const consoleMessages: string[] = [];
    page.on('console', message => consoleMessages.push(message.text()));
    const mock=await installDemoSession(page,context,baseURL,as);
    page.once('close',()=>{void cleanup();});browser.once('disconnected',()=>{void cleanup();});
    await page.goto(baseURL+'/');
    console.log(`SIMULATION — ${banner}\n請在頁面上方切換合成帳號；關閉視窗或 Ctrl+C 結束。`);
    return {page,context,mock,baseURL,consoleMessages,close:cleanup};
  } catch(error) {await cleanup();throw error;}
}
export async function main(args=process.argv.slice(2)) {
  let mobile=false,as:Actor='alpha';
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--mobile')mobile=true;
    else if(args[i]==='--as'&&Object.hasOwn(actors,args[i+1]))as=args[++i] as Actor;
    else throw new Error('用法：npm run demo:mock -- [--mobile] [--as alpha|beta|guest|outsider]');
  }
  await launchDemo({mobile,as});
}
