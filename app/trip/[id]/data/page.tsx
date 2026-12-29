'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Card, PageHead } from '@/components/ui';
import { AI_IMPORT, RECYCLE_BIN } from '@/lib/featureFlags';
import SpreadsheetImport from '@/components/SpreadsheetImport';
import Modal from '@/components/Modal';
import BottomTabs from '@/components/BottomTabs';
export default function Page(){
 const {id}=useParams<{id:string}>(),client=useQueryClient();
 const [spreadsheet,setSpreadsheet]=useState(false);
 return <main className="ui-page max-w-3xl pb-28 space-y-4">
  <PageHead scene="coast" title="進階資料管理" actions={<Link className="ui-btn ui-btn-soft" href={`/trip/${id}`}>返回旅程</Link>} />
  <Card><h2>匯入與還原</h2><div className="flex flex-wrap gap-3 mt-3">
   <Button variant="secondary" onClick={()=>setSpreadsheet(true)}>匯入試算表</Button>
   {AI_IMPORT && <Link className="ui-btn ui-btn-soft" href={`/trip/${id}/import`}>JSON 匯入、收據與撤銷</Link>}
   {RECYCLE_BIN && <Link className="ui-btn ui-btn-soft" href={`/trip/${id}/recycle`}>回收桶與版本</Link>}
  </div></Card>
  <Modal isOpen={spreadsheet} title="匯入行程資料" onClose={()=>setSpreadsheet(false)}><SpreadsheetImport tripId={id} tripInfo={null} onImportComplete={()=>void client.invalidateQueries({queryKey:['itinerary']})} onClose={()=>setSpreadsheet(false)} /></Modal>
  <BottomTabs />
 </main>;
}
