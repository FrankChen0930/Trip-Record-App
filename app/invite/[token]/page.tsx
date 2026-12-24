import InviteLanding from '@/features/management/InviteLanding';
import '@/features/management/style.css';
export const metadata = { title: '旅伴邀請', referrer: 'no-referrer' as const, robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteLanding token={token} />;
}
