import ProposalPage from '@/features/travel-mates/ProposalPage';
export default async function Page({params}:{params:Promise<{id:string;proposalId:string}>}) {
 const {id,proposalId}=await params;
 return <ProposalPage tripId={id} proposalId={proposalId}/>;
}
