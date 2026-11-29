import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-5 p-6 text-center" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <h1 className="text-2xl font-bold">找不到這個頁面</h1>
      <p style={{ color: 'var(--color-ink-muted)' }}>頁面可能已移動，請確認網址或返回首頁。</p>
      <Link href="/" className="rounded-[var(--radius-control)] px-4 py-2 font-medium" style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)' }}>返回首頁</Link>
    </main>
  );
}
