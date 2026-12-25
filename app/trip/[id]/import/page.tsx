import { notFound } from 'next/navigation';
import { AI_IMPORT } from '@/lib/featureFlags';
import { localImportEnabled } from '@/lib/import/supabase';
import ImportPage from '@/features/import/ImportPage';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!AI_IMPORT) notFound();
  const { id } = await params;
  return <ImportPage tripId={id} local={localImportEnabled()} />;
}
