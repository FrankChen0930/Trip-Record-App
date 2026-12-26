'use client';

import { Landscape } from '@/components/scene/Landscape';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import { Button } from '@/components/ui/Button';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main
      className="min-h-screen flex flex-col items-center justify-center gap-5 p-6 text-center"
      style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <div className="w-full max-w-xl h-40 overflow-hidden rounded-3xl">
        <Landscape scene="coast" />
      </div>
      <h1 className="text-2xl font-bold">暫時無法載入頁面</h1>
      <p style={{ color: 'var(--color-ink-muted)' }}>發生了一點問題，請重試或返回首頁。</p>
      <Button onClick={reset}>重試</Button>
      <TransitionLink
        href="/"
        className="ui-btn ui-btn-secondary"
        style={{ color: 'var(--color-primary-strong)' }}>返回首頁</TransitionLink>
    </main>
  );
}
