import type { MutableRefObject } from 'react';
import type { ItineraryItem } from '@/lib/types';
import type { TravelLeg } from '@/features/map/hooks/useOsrmRoute';
import TimelineStop from './TimelineStop';
import type { UpdateTicket } from './TicketProgress';
export default function DayTimeline({ readOnly=false, items, legs, highlightedId, onHighlight, onEdit, onDelete, onTicket, members, itemRefs }: {
    readOnly?: boolean;
    items: ItineraryItem[];
    legs?: Record<string, TravelLeg>;
    highlightedId: string | null;
    onHighlight: (id: string | null) => void;
    onEdit: (item: ItineraryItem) => void;
    onDelete: (id: string) => void;
    onTicket: UpdateTicket;
    members: string[];
    itemRefs: MutableRefObject<Record<string, HTMLDivElement | null>>;
}) {
    if (!items.length)
        return <div className="empty-state"><div className="empty-state-icon">🧭</div><h3>今天還沒有行程</h3><p>點擊右下角的 + 按鈕新增行程！</p></div>;
    return <div className="detail-timeline">{items.map((item, index) => <TimelineStop key={item.id} readOnly={readOnly} item={item} index={index} last={index === items.length - 1} leg={legs?.[item.id]} highlighted={highlightedId === item.id} onHighlight={onHighlight} members={members} onEdit={onEdit} onDelete={onDelete} onTicket={onTicket} stopRef={element => { itemRefs.current[item.id] = element; }}/>)}</div>;
}
