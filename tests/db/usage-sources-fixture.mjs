import { applyReviewed } from './reviewed-sql.mjs';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function usageSourcesFixture(tag){
 const db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 await applyReviewed(db);
 const q=async(s,a=[])=>(await db.query(s,a)).rows;
 const as=async(n,fn,role='authenticated')=>{
  await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
  try{return await fn();}finally{await db.exec('reset role');}
 };
 for(let n=1;n<=3;n++){
  await q('insert into auth.users(id,email) values($1,$2)',[id(n),`${tag}-${n}@example.test`]);
  await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成圈');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成旅程',$2,'2027-01-16','2027-01-20')",[id(80),id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(80)}','${id(12)}','one_off');update trip_members set platform_role='owner' where id='${id(11)}';update app_import.state set enabled=true;`);
 return {db,q,as,trip:id(80)};
}
