import { itineraryTransport } from '@/features/travel/transport';
import { useState, type CSSProperties, type Ref } from 'react';
import { Pencil, Trash2, Check, Footprints, MapPin } from 'lucide-react';
import Modal from '@/components/Modal';
import { IconButton, Button } from '@/components/ui';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import type { ItineraryItem } from '@/lib/types';
import type { TravelLeg as Leg } from '@/features/map/hooks/useOsrmRoute';
import { mapLinks, transportColors, stopCategory } from '../detail';
import OpeningHours from './OpeningHours';
import TicketProgress, { type UpdateTicket } from './TicketProgress';
import TravelLeg from './TravelLeg';
export interface StopProps {
  readOnly?: boolean;
  visited?: boolean;
  showVisits?: boolean;
  onVisit?: () => void;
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
export default function TimelineStop({ readOnly = false, item, index, last, highlighted, leg, members, onHighlight, onEdit, onDelete, onTicket, stopRef, visited = false, showVisits = false, onVisit }: StopProps) {
  const [open, setOpen] = useState(false);
  const storedCategory = 'category' in item && typeof item.category === 'string' ? item.category : null;
  const address = 'address' in item && typeof item.address === 'string' ? item.address : null;
  const category = stopCategory(storedCategory, item.item_type);
  const art = placeFor(storedCategory ?? item.item_type, item.location);
  const links = mapLinks(item.map_url);
  const style = {
    '--segment': transportColors[item.transport_type] || 'var(--tint-a-ink)',
    '--category': 'var(--tint-c-ink)',
  } as CSSProperties;
  return (
    <div
      ref={stopRef}
      id={`stop-${item.id}`}
      style={style}
      className={`detail-stop${last ? ' is-last' : ''}${highlighted ? ' is-highlighted' : ''}`}
    >
      {leg && <TravelLeg leg={leg} />}
      <div className="detail-time">
        {item.start_time?.slice(0, 5) || '時間未定'}
        <small>{itineraryTransport(item.transport_type)}</small>
        {item.end_time && <small>至 {item.end_time.slice(0, 5)}</small>}
      </div>
      <div className="detail-node">
        <b>{index + 1}</b>
      </div>
      <article
        tabIndex={0}
        aria-label={`第 ${index + 1} 站 ${item.location}`}
        className="detail-stop-card"
        onClick={event => { if (!(event.target as Element).closest('button, a, input, select, textarea, summary')) setOpen(true); }}
        onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setOpen(true); } }}
        onMouseEnter={() => onHighlight(item.id)}
        onMouseLeave={() => onHighlight(null)}
        onFocus={() => onHighlight(item.id)}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) onHighlight(null);
        }}
      >
        <div className="detail-stop-title">
          <PlaceArt place={art} />
          <div className="detail-stop-copy">
            <button className="detail-open-stop" onClick={() => setOpen(true)} aria-label={`查看 ${item.location}`}>
              <h3>{item.location}</h3>
            </button>
            {category && <span className="detail-category">{category}</span>}
            {address && <p className="detail-stop-address" title={address}>{address}</p>}
          </div>
          {showVisits && item.item_type === 'activity' && <button
            className="detail-visit-check"
            aria-label={visited ? `${item.location} 已造訪` : `前往確認 ${item.location} 的足跡`}
            aria-pressed={visited || undefined}
            disabled={readOnly || visited}
            onClick={onVisit}
          >
            {visited ? <Check aria-hidden="true" /> : <Footprints aria-hidden="true" />}
          </button>}
        </div>
        {item.note && <p className="detail-note">{item.note}</p>}
        {item.item_type === 'ticket' && <TicketProgress readOnly={readOnly} item={item} members={members} onUpdate={onTicket} />}
        <div className="detail-stop-footer">
          <button className="detail-sheet-hint" onClick={() => setOpen(true)}>查看詳情</button>
          <div className="detail-actions">
            <IconButton disabled={readOnly} onClick={() => onEdit(item)} label={`編輯 ${item.location}`}><Pencil aria-hidden="true" /></IconButton>
            <IconButton disabled={readOnly} danger onClick={() => onDelete(item.id)} label={`刪除 ${item.location}`}><Trash2 aria-hidden="true" /></IconButton>
          </div>
        </div>
      </article>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={item.location}>
        <div className="detail-stop-sheet">
          <PlaceArt place={art} />
          {category && <span className="detail-category">{category}</span>}
          <p className="ui-num">
            {item.start_time?.slice(0, 5) || '時間未定'}
            {item.end_time && ` – ${item.end_time.slice(0, 5)}`}
          </p>
          {address && <p className="detail-stop-address">{address}</p>}
          {item.note && <p className="detail-note">{item.note}</p>}
          <OpeningHours item={item} />
          <div className="detail-actions detail-map-links">{links.map((link, i) => <a key={i} href={link.url} target="_blank" rel="noopener noreferrer">
            <MapPin size={16} aria-hidden="true" />
            {link.name}
          </a>)}</div>
          <div className="detail-form-footer">
            <Button
              variant="secondary"
              disabled={readOnly}
              aria-label={`編輯 ${item.location}`}
              icon={<Pencil aria-hidden="true" />}
              onClick={() => { setOpen(false); onEdit(item); }}
            >編輯</Button>
            <Button
              variant="danger"
              disabled={readOnly}
              aria-label={`刪除 ${item.location}`}
              icon={<Trash2 aria-hidden="true" />}
              onClick={() => onDelete(item.id)}
            >刪除</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
