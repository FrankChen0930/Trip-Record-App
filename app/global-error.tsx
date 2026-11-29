'use client';

import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Button } from '@/components/ui/Button';

// 根版型失敗時不依賴它的樣式載入，保留最小可操作畫面。
const theme = {
  '--color-primary': '#1D9E75',
  '--color-primary-strong': '#0F6E56',
  '--color-bg-page': '#F2FAF7',
  '--color-ink': '#1F2A27',
  '--radius-control': '9px',
} as CSSProperties;

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-Hant">
      <body style={{ ...theme, margin: 0, background: 'var(--color-bg-page)', color: 'var(--color-ink)', fontFamily: 'sans-serif' }}>
        <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 24, boxSizing: 'border-box', textAlign: 'center' }}>
          <h1>暫時無法開啟應用程式</h1>
          <p>請重試，或返回首頁重新開始。</p>
          <Button onClick={reset}>重試</Button>
          <Link href="/" style={{ color: 'var(--color-primary-strong)' }}>返回首頁</Link>
        </main>
      </body>
    </html>
  );
}
