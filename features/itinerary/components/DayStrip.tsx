import { experienceNow } from '@/lib/uiux-clock';
import { BedDouble } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ItineraryItem, TripAccommodation } from '@/lib/types';
import { dayDate, isToday } from '../detail';
export default function DayStrip({ days, activeDay, startDate, dayZero, items, stays, onSelect, timeZone }: {
  days: number[];
  activeDay: number;
  startDate?: string;
  dayZero: boolean;
  items: ItineraryItem[];
  stays: TripAccommodation[];
  onSelect: (day: number) => void;
  timeZone?: string;
}) {
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = selected.current;
    const strip = button?.parentElement;
    if (!button || !strip) return;
    const left = button.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft) strip.scrollTo({ left, behavior: 'instant' });
    else if (left + button.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: left + button.offsetWidth - strip.clientWidth, behavior: 'instant' });
    }
  }, [activeDay]);
  return <div className="detail-days">
    <div role="group" aria-label="選擇行程日期">{days.map(day => <button
      key={day}
      ref={day === activeDay ? selected : undefined}
      aria-pressed={day === activeDay}
      onClick={() => onSelect(day)}
    >
      <b>Day {day}</b>
      <span>{dayDate(startDate, day, dayZero)}</span>
      <span>
        {items.filter(item => item.day === day).length}
        站
        {stays.some(stay => stay.day === day) && <BedDouble size={13} aria-label="有住宿" />}
      </span>
      {isToday(startDate, day, dayZero, experienceNow(), timeZone) && <em>今天</em>}
    </button>)}</div>
  </div>;
}
