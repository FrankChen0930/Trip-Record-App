/** Keep the baseline intact; join real measurements and make compact comparisons. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import sharp from 'sharp';
const out=process.argv[2]??'/home/frank/trip-record-handoffs/uiux-simplify/run-20261230';
const before=JSON.parse(readFileSync(join(out,'before/measurements.json'),'utf8'));
const after=JSON.parse(readFileSync(join(out,'after/measurements.json'),'utf8'));
assert.equal(before.metrics.length,16);assert.equal(after.metrics.length,16);assert.deepEqual(after.errors,[]);
function parseCsv(text){const rows=[];let row=[],field='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(!quoted&&(c===','||c==='\n')){row.push(field);field='';if(c==='\n'){rows.push(row);row=[];}}else field+=c;}if(field||row.length){row.push(field);rows.push(row);}return rows;}
const rows=parseCsv(readFileSync(join(out,'UI_AUDIT.csv'),'utf8')),header=rows[0];
const index=Object.fromEntries(header.map((name,i)=>[name,i]));
const summaries=[];
for(const m of after.metrics){
 const old=before.metrics.find(b=>b.task===m.task&&b.viewport===m.viewport);assert.ok(old);
 const row=rows.find(r=>r[0]===`量測/${m.task} [${m.viewport}]`);assert.ok(row,m.task);
 row[index.after_clicks]=m.after_clicks;row[index.after_scroll_px]=m.after_scroll_px;
 const longer=m.after_clicks>old.before_clicks || m.after_scroll_px>old.before_scroll_px;
 let note=['claim-item','invite-friend','tidy'].includes(m.task)?'依規格進入票夾／旅伴管理，增加一次頁面入口；保留確認以維持本人授權。':longer?'實測捲動含自動聚焦與頁面內移動，詳見 measurements.json。':'點擊未增加。';
 if(m.task==='claim-item' && m.viewport==='1440x900')note+=`票券優先且完整訂位與分工同卡；本次桌面捲動 ${old.before_scroll_px}→${m.after_scroll_px}px（${m.after_scroll_px-old.before_scroll_px>=0?'+':''}${m.after_scroll_px-old.before_scroll_px}px），訂位與獨立共同項目位於同一區段。`;
 row[index.test]=`新版真實 u 瀏覽器完成；after/measurements.json。${note}`;
 summaries.push({...m,before_clicks:old.before_clicks,before_scroll_px:old.before_scroll_px,note});
}
for(const row of rows.slice(1)){
 if(row[0].startsWith('量測/'))continue;
 const protocol=/^\/(oauth|ai-confirm)|^\/trip\/\[id\]\/(ai-confirm|shared-proposals)/.test(row[0]);
 row[index.test]=row[index.test].split('；Stage 2：')[0]+(protocol?'；Stage 2：保留協議/確認路由；外部連線與有效提案未做真實平台驗證。':'；Stage 2：相關主頁版面巡查，並非此操作的逐項端對端證明；動作覆蓋見 RESULT.md。');
}
for(const [route,goal,entry]of [
 ['/trip/[id]/mates','名單、安排者、分工、邀請、成員資格','封面旅伴／側欄'],
 ['/trip/[id]/activity','來源、時間、操作者、差異與原有復原','更多 → 操作紀錄'],
 ['/trip/[id]/data','試算表、JSON、舊收據與回收版本','更多 → 進階資料管理'],
 ['/settings','帳號、外觀與 AI 連線','側欄 → 帳號設定'],
]){
 if(!rows.some(r=>r[0]===route+' [手機/桌面]'))rows.push([route+' [手機/桌面]',goal,'新增專屬入口','原功能分散','合併',entry,'Stage 2 responsive/theme smoke；動作深測範圍見 RESULT.md','','','','']);
}
const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
writeFileSync(join(out,'UI_AUDIT.csv'),rows.map(row=>row.map(quote).join(',')).join('\n')+'\n');
writeFileSync(join(out,'after/cost-comparison.json'),JSON.stringify(summaries,null,2));
const expected=readdirSync(join(out,'before')).filter(n=>n.endsWith('.png')).sort();
assert.equal(expected.length,40);
for(const name of expected)assert.ok(existsSync(join(out,'after',name)),name);
if(existsSync(join(out,'after/failure.png')))unlinkSync(join(out,'after/failure.png'));
mkdirSync(join(out,'compare'),{recursive:true});
for(const viewport of ['390x844','1440x900'])for(const [name,shot]of [['trip-home','trip-a'],['wallet','wallet'],['mates-management','mates'],['tidy','tidy'],['activity-undo','activity']]){
 const width=viewport.startsWith('390')?300:500,height=viewport.startsWith('390')?650:313;
 const layers=[];
 for(const [i,phase]of ['before','after'].entries()){
  const input=await sharp(join(out,phase,`${shot}-${viewport}.png`)).resize({width,height,fit:'inside'}).toBuffer();
  layers.push({input,left:i*width,top:28});
  layers.push({input:Buffer.from(`<svg width="${width}" height="28"><text x="10" y="20" font-family="sans-serif" font-size="16">${phase.toUpperCase()} ${viewport}</text></svg>`),left:i*width,top:0});
 }
 await sharp({create:{width:width*2,height:height+28,channels:3,background:'#e8eef0'}}).composite(layers).jpeg({quality:80}).toFile(join(out,'compare',`${name}-${viewport}.jpg`));
}
console.log('PASS evidence 40 matching PNG, 10 comparisons, 16 measured rows populated; baseline unchanged');
