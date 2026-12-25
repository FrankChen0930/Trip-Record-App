import { Pencil, Trash2 } from 'lucide-react';
import type { Trip } from '@/lib/types';

export function TripActions({ trip, onEdit, onDelete }: {
  trip: Trip; onEdit: (trip: Trip) => void; onDelete: (id: string) => void;
}) {
  if (trip.shared_preview) return null;
  return <div className="home-trip-actions">
    <button type="button" aria-label={`編輯 ${trip.name}`} onClick={() => onEdit(trip)}><Pencil size={16} /></button>
    <button type="button" aria-label={`刪除 ${trip.name}`} onClick={() => onDelete(trip.id)}><Trash2 size={16} /></button>
  </div>;
}
