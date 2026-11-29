import { useEffect, useRef } from 'react';
import type { ItineraryItem, TripAccommodation } from '@/lib/types';
import { dayDate, isToday } from '../detail';
export default function DayStrip({ days, activeDay, startDate, dayZero, items, stays, onSelect }: {
    days: number[];
    activeDay: number;
    startDate?: string;
    dayZero: boolean;
    items: ItineraryItem[];
    stays: TripAccommodation[];
    onSelect: (day: number) => void;
}) {
    const selected = useRef<HTMLButtonElement>(null);
    useEffect(() => { selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [activeDay]);
    return <div className="detail-days"><div role="group" aria-label="選擇行程日期">{days.map(day => <button key={day} ref={day === activeDay ? selected : undefined} aria-pressed={day === activeDay} onClick={() => onSelect(day)}>
    <b>Day {day}</b><span>{dayDate(startDate, day, dayZero)}</span><span>{items.filter(item => item.day === day).length} 站{stays.some(stay => stay.day === day) && '・🛏'}</span>
    {isToday(startDate, day, dayZero) && <em>今天</em>}
  </button>)}</div></div>;
}
