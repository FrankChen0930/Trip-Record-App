import type { ReactNode } from 'react';
import type { Group, Trip } from '@/lib/types';
import type { MapPoint } from '@/features/map/components/TripMap';

export interface HomeLayoutProps {
  trips: Trip[];
  groups: Group[];
  featured: Trip | null;
  today: string | Date;
  greeting: string;
  totals: { trips: number; days: number };
  photos: number | '—';
  points: MapPoint[];
  controls: ReactNode;
  emptyState: ReactNode;
  registerTrip: (id: string, node: HTMLDivElement | null) => void;
  onEdit: (trip: Trip) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
  canCreateTrip: boolean;
}
