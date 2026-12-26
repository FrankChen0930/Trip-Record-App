import { Fragment, type ReactNode, type MutableRefObject } from 'react';
import type { ItineraryItem } from '@/lib/types';
import type { TravelLeg } from '@/features/map/hooks/useOsrmRoute';
import TimelineStop from './TimelineStop';
import { Plus } from 'lucide-react';
import { EmptyState } from '@/components/ui';
import type { UpdateTicket } from './TicketProgress';
export default function DayTimeline({ readOnly = false, items, legs, highlightedId, onHighlight, onEdit, onDelete, onTicket, members, itemRefs, visitedIds = [], showVisits = false, onVisit, onInsert, fixed }: {
  fixed?: (slot: { from: string; to: string; first: boolean; last: boolean; }) => ReactNode;
  readOnly?: boolean;
  visitedIds?: string[];
  showVisits?: boolean;
  onVisit?: () => void;
  onInsert?: (before: ItineraryItem, after: ItineraryItem) => void;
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
  if (!items.length) return <>
    {fixed?.({ from: '00:00', to: '24:00', first: true, last: true })}
    <EmptyState place="park" title="今天還沒有行程">點擊加行程，安排今天的第一站。</EmptyState>
  </>;
  return (
    <div className="detail-timeline">
      {items.map((item, index) => <Fragment key={item.id}>
        {fixed?.({ from: items.slice(0, index).findLast(stop => !!stop.start_time)?.start_time?.slice(0, 5) ?? '00:00', to: item.start_time?.slice(0, 5) ?? '00:00', first: index === 0, last: false })}
        <TimelineStop
          readOnly={readOnly}
          item={item}
          index={index}
          last={index === items.length - 1}
          leg={legs?.[item.id]}
          highlighted={highlightedId === item.id}
          onHighlight={onHighlight}
          members={members}
          onEdit={onEdit}
          onDelete={onDelete}
          onTicket={onTicket}
          visited={visitedIds.includes(item.id)}
          showVisits={showVisits}
          onVisit={onVisit}
          stopRef={element => { itemRefs.current[item.id] = element; }}
        />
        {!readOnly && index < items.length - 1 && onInsert && <button className="detail-insert" onClick={() => onInsert(item, items[index + 1])}>
          <Plus size={16} aria-hidden="true" />
          插入一站
        </button>}
      </Fragment>)}
      {fixed?.({ from: items.findLast(stop => !!stop.start_time)?.start_time?.slice(0, 5) ?? '00:00', to: '24:00', first: false, last: true })}
    </div>
  );
}
