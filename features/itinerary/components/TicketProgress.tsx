import { useState } from 'react';
import type { ItineraryItem } from '@/lib/types';

export type UpdateTicket = (id: string, member: string, link: string | null, ready: boolean) => void;

export default function TicketProgress({ readOnly=false, item, members, onUpdate }: {
  readOnly?: boolean;
  item: ItineraryItem;
  members: string[];
  onUpdate: UpdateTicket;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const ready = members.filter(name => item.member_statuses?.find(status => status.member_name === name)?.is_ready).length;

  return (
    <div className="detail-tickets">
      <p>取票進度 <strong>{ready}/{members.length}</strong></p>
      <div className="detail-ticket-track" role="progressbar" aria-label="取票進度"
        aria-valuenow={ready} aria-valuemin={0} aria-valuemax={members.length || 1}>
        <i style={{ width: `${members.length ? ready / members.length * 100 : 0}%` }} />
      </div>
      {members.map(name => {
        const status = item.member_statuses?.find(status => status.member_name === name);
        return (
          <div key={name} className="detail-ticket-member">
            <div className="detail-ticket-row">
              <span className={status?.is_ready ? 'is-ready' : ''}>{status?.is_ready ? '✓' : '○'} {name}</span>
              <div className="detail-actions">
                <button disabled={readOnly} onClick={() => { setEditing(name); setLink(status?.ticket_link || ''); }}>傳連結</button>
                {status?.ticket_link && (
                  <a href={status.ticket_link} target="_blank" rel="noopener noreferrer"
                    onClick={() => {if(!readOnly)onUpdate(item.id, name, status.ticket_link, true);}}>領票</a>
                )}
              </div>
            </div>
            {editing === name && (
              <form className="detail-ticket-input" onSubmit={event => {
                event.preventDefault();
                onUpdate(item.id, name, link, !!status?.is_ready);
                setEditing(null);
              }}>
                <input aria-label={`${name} 的取票網址`} autoFocus type="url" value={link}
                  onChange={event => setLink(event.target.value)} placeholder="https://…" />
                <button type="submit">儲存</button>
                <button type="button" onClick={() => setEditing(null)}>取消</button>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
