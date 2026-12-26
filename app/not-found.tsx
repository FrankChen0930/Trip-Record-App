import { Landscape } from '@/components/scene/Landscape';
import { TransitionLink } from '@/features/transitions/TransitionLink';

export default function NotFound() {
  return (
    <main
      className="min-h-screen flex flex-col items-center justify-center gap-5 p-6 text-center"
      style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <div className="w-full max-w-xl h-40 overflow-hidden rounded-3xl">
        <Landscape scene="coast" />
      </div>
      <h1 className="text-2xl font-bold">找不到這個頁面</h1>
      <p style={{ color: 'var(--color-ink-muted)' }}>頁面可能已移動，請確認網址或返回首頁。</p>
      <TransitionLink
        href="/"
        className="ui-btn ui-btn-primary"
        style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)' }}>返回首頁</TransitionLink>
    </main>
  );
}
