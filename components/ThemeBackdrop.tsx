'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useAppTheme } from '@/features/theme/useAppTheme';

function AuroraCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    // 固定星點座標，縮放及減少動態效果時不重新閃爍。
    const stars = Array.from({ length: 65 }, (_, i) => [
      ((i * 137.508) % 1000) / 1000, ((i * 73.31) % 600) / 1000, .5 + (i % 4) * .25,
    ]);
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = -Infinity;
    let elapsed = 0;
    function draw() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      stars.forEach(([x, y, r], i) => {
        ctx.globalAlpha = .4 + .3 * Math.sin(elapsed / 1800 + i);
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x * width, y * height, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      ['rgba(43,214,154,.24)', 'rgba(127,200,248,.18)', 'rgba(255,181,71,.1)'].forEach((color, i) => {
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + 12; x += 12) {
          ctx.lineTo(x, height * (.25 + i * .07) + Math.sin(x / 110 + elapsed / 5000 + i * 2) * 40 + Math.sin(x / 55 + elapsed / 3500) * 14);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        const gradient = ctx.createLinearGradient(0, height * .1, 0, height * .85);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, 'transparent');
        ctx.fillStyle = gradient;
        ctx.fill();
      });
    }
    function tick(now: number) {
      if (document.hidden || motion.matches) return;
      if (now - last >= 1000 / 30) {
        elapsed += Math.min(now - last, 70);
        last = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function restart() {
      cancelAnimationFrame(frame);
      last = -Infinity;
      if (!document.hidden) {
        draw();
        if (!motion.matches) frame = requestAnimationFrame(tick);
      }
    }
    function resize() {
      if (!canvas || !ctx) return;
      // 邏輯解析度上限 900，DPR 上限 2，避免全螢幕高解析度畫布耗電。
      width = Math.min(innerWidth, 900);
      height = Math.max(240, width * innerHeight / innerWidth);
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      restart();
    }
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', restart);
    motion.addEventListener('change', restart);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', restart);
      motion.removeEventListener('change', restart);
    };
  }, []);
  return <canvas ref={ref} className="h-full w-full" />;
}

export function ThemeBackdrop() {
  const { theme } = useAppTheme();
  const pathname = usePathname();
  if (/^\/trip\/[^/]+\/plan\/?$/.test(pathname ?? '')) return null;
  return (
    <div className="theme-backdrop" aria-hidden="true">
      {theme === 'sky' && <div className="theme-clouds"><i /><i /><i /></div>}
      {theme === 'postcard' && <div className="theme-warm-blobs" />}
      {theme === 'aurora' && <AuroraCanvas />}
    </div>
  );
}
