import { itineraryTransport } from '@/features/travel/transport';
import type { CSSProperties, Ref } from 'react';
import type { ItineraryItem } from '@/lib/types';
import type { TravelLeg as Leg } from '@/features/map/hooks/useOsrmRoute';
import { classifyStop, mapLinks, transportColors, transportEmoji } from '../detail';
import OpeningHours from './OpeningHours';
import TicketProgress, { type UpdateTicket } from './TicketProgress';
import TravelLeg from './TravelLeg';

export interface StopProps {
  readOnly?: boolean;
  item: ItineraryItem;
  index: number;
  last: boolean;
  highlighted: boolean;
  leg?: Leg;
  members: string[];
  onHighlight: (id: string | null) => void;
  onEdit: (item: ItineraryItem) => void;
  onDelete: (id: string) => void;
  onTicket: UpdateTicket;
  stopRef: Ref<HTMLDivElement>;
}

export default function TimelineStop({ readOnly=false, item, index, last, highlighted, leg, members, onHighlight, onEdit, onDelete, onTicket, stopRef }: StopProps) {
  const category = classifyStop(item);
  const links = mapLinks(item.map_url);
  const style = {
    '--segment': transportColors[item.transport_type] || '#3b82f6',
    '--category': category.color,
    animationDelay: `${Math.min(index, 12) * 55}ms`,
  } as CSSProperties;

  return (
    <div ref={stopRef} id={`stop-${item.id}`} style={style}
      className={`detail-stop${last ? ' is-last' : ''}${highlighted ? ' is-highlighted' : ''}`}>
      {leg && <TravelLeg leg={leg} />}
      <div className="detail-time">
        {item.start_time?.slice(0, 5) || '時間未定'}
        <small>{transportEmoji[item.transport_type] || '🚏'} {itineraryTransport(item.transport_type)}</small>
        {item.end_time && <small>至 {item.end_time.slice(0, 5)}</small>}
      </div>
      <div className="detail-node"><b>{index + 1}</b></div>
      <article tabIndex={0} aria-label={`第 ${index + 1} 站 ${item.location}`} className="detail-stop-card"
        onMouseEnter={() => onHighlight(item.id)} onMouseLeave={() => onHighlight(null)}
        onFocus={() => onHighlight(item.id)} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) onHighlight(null);
        }}>
        <div className="detail-stop-heading">
          <span className="detail-category">{category.label}</span>
          <div className="detail-actions">
            <button disabled={readOnly} onClick={() => onEdit(item)} aria-label={`編輯 ${item.location}`}>編輯</button>
            <button disabled={readOnly} className="detail-delete" onClick={() => onDelete(item.id)} aria-label={`刪除 ${item.location}`}>刪除</button>
          </div>
        </div>
        <h3>{item.location}</h3>
        {item.note && <p className="detail-note">{item.note}</p>}
        <OpeningHours item={item} />
        {links.length > 0 && (
          <div className="detail-actions detail-map-links">
            {links.map((link, index) => <a key={index} href={link.url} target="_blank" rel="noopener noreferrer">📍 {link.name}</a>)}
          </div>
        )}
        {item.item_type === 'ticket' && <TicketProgress readOnly={readOnly} item={item} members={members} onUpdate={onTicket} />}
      </article>
    </div>
  );
}
