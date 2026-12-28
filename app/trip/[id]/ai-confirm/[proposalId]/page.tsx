import ConnectionPage from '@/lib/ai-connect/ConnectionPage';
export default async function Page({params}:{params:Promise<{id:string;proposalId:string}>}) {const {id,proposalId}=await params;return <ConnectionPage key={proposalId} mode="proposal" tripId={id} proposalId={proposalId}/>;}
