import ConnectionPage from '@/lib/ai-connect/ConnectionPage';
export default async function Page({params}:{params:Promise<{proposalId:string}>}) {const {proposalId}=await params;return <ConnectionPage key={proposalId} mode="proposal" proposalId={proposalId}/>;}
