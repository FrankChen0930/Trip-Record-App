'use client';
import { useParams } from 'next/navigation';
import TripSettings from '@/features/management/TripSettings';
import '@/features/management/style.css';
export default function Page() { const { id } = useParams<{ id: string }>(); return <TripSettings tripId={id} />; }
