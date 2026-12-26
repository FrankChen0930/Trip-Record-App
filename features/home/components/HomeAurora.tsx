'use client';
import { useEffect, useRef } from 'react';
import { HomeStats } from './HomeStats';
import { TripCard } from './TripCard';
import type { HomeLayoutProps } from './types';
export function HomeAurora(props: HomeLayoutProps) {
  const road = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = road.current;
    if (!element) return;
    let snapTimer: ReturnType<typeof setTimeout>;
    const onWheel = (event: WheelEvent) => {
      if (!matchMedia('(min-width: 1024px)').matches || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1);
      const next = Math.max(0, Math.min(element.scrollWidth - element.clientWidth, element.scrollLeft + delta));
      // 到達道路兩端時讓頁面正常垂直捲動，不困住使用者。
      if (next !== element.scrollLeft) {
        event.preventDefault();
        // 連續滾輪事件期間暫停強制吸附，避免每次小位移都彈回原卡。
        clearTimeout(snapTimer);
        element.style.scrollSnapType = 'none';
        element.scrollLeft = next;
        snapTimer = setTimeout(() => {
          // 小幅滾輪也前往該方向的卡片，避免重新吸附時退回原處。
          const positions = Array.from(element.querySelectorAll<HTMLElement>('[data-trip-card]')).map(card => card.offsetLeft);
          const target = delta > 0
            ? positions.find(position => position >= element.scrollLeft - 1)
            : positions.reverse().find(position => position <= element.scrollLeft + 1);
          element.style.scrollSnapType = '';
          element.scrollTo({
            left: target ?? (delta > 0 ? element.scrollWidth : 0),
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
          });
        }, 180);
      }
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
      clearTimeout(snapTimer);
      element.style.scrollSnapType = '';
    };
  }, [props.trips.length]);
  const move = (direction: number) => {
    const element = road.current;
    if (!element) return;
    element.scrollBy({
      left: direction * element.clientWidth * 0.8,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  };
  return <main className="home-layout home-aurora">
    <header className="home-theme-header">
      <div>
        <p className="home-eyebrow">把星光收進回憶</p>
        <h1 className="home-title">
          公路上的
          <br />
          <em>每一個夜晚</em>
        </h1>
      </div>
      <HomeStats {...props} countdown />
    </header>
    {props.controls}
    {props.trips.length === 0 ? props.emptyState : <>
      <div className="home-road-controls">
        <p id="home-road-help">沿著公路探索旅程 · 可用方向鍵或捲動</p>
        <div>
          <button type="button" aria-label="上一段旅程" aria-controls="home-road" onClick={() => move(-1)}>←</button>
          <button type="button" aria-label="下一段旅程" aria-controls="home-road" onClick={() => move(1)}>→</button>
        </div>
      </div>
      <div
        ref={road}
        id="home-road"
        className="home-road"
        role="region"
        aria-label="旅程公路"
        aria-describedby="home-road-help"
        tabIndex={0}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !matchMedia('(min-width: 1024px)').matches) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1);
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault(); event.currentTarget.scrollLeft = event.key === 'Home' ? 0 : event.currentTarget.scrollWidth;
          }
        }}
      >
        <div className="home-road-track">{props.trips.map(trip => <TripCard key={trip.id} {...props} trip={trip} layout="aurora" />)}</div>
      </div>
    </>}
  </main>;
}
