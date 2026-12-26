'use client';

import { Landscape } from '@/components/scene/Landscape';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Button } from '@/components/ui/Button';

// 根版型失敗時不依賴它的樣式載入，保留最小可操作畫面。
const theme = {
  '--color-primary': '#1D9E75',
  '--color-primary-strong': '#0F6E56',
  '--color-bg-page': '#F2FAF7',
  '--color-ink': '#1F2A27',
  '--radius-control': '12px',
  '--scene-sky-1': '#6DB9F2', '--scene-sky-2': '#D9F0FF', '--scene-sun': '#FFD15C',
  '--scene-cloud': '#FFFFFF', '--scene-far': '#A9CFE8', '--scene-mid': '#6FB7A8',
  '--scene-near': '#3E9C80', '--scene-leaf': '#2B8466', '--scene-water': '#4FA9DB',
  '--scene-glint': '#E4F7FF', '--scene-stone': '#C6CEDA', '--scene-light': '#FFF3C9',
  '--scene-wall': '#FFF9EC', '--scene-accent': '#E9674A', '--scene-roof': '#2F4668',
  '--scene-stars': '0', '--scene-clouds': '1', '--scene-aurora': 'transparent', '--scene-aurora-2': 'transparent',
} as CSSProperties;

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="zh-Hant">
      <body
        style={{ ...theme, margin: 0, background: 'var(--color-bg-page)', color: 'var(--color-ink)', fontFamily: 'sans-serif' }}>
        <main
          style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 24, boxSizing: 'border-box', textAlign: 'center' }}>
          <div style={{ width: '100%', maxWidth: 540, height: 180, overflow: 'hidden', borderRadius: 24 }}>
            <Landscape scene="coast" />
          </div>
          <h1>暫時無法開啟應用程式</h1>
          <p>請重試，或返回首頁重新開始。</p>
          <Button
            style={{ minHeight: 48, padding: '12px 24px', border: 0, borderRadius: 12, background: 'var(--color-primary-strong)', color: 'var(--scene-cloud)', fontSize: 16, fontWeight: 700 }}
            onClick={reset}>重試</Button>
          <Link
            href="/"
            style={{ color: 'var(--color-primary-strong)', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>返回首頁</Link>
        </main>
      </body>
    </html>
  );
}
