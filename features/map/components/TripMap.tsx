'use client';

import { useEffect, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { getGoogleLoadState, getGoogleServerState, loadGoogleMaps, reportGoogleFailure, subscribeGoogleLoad } from '../googleLoader';
import { selectMapProvider } from '../mapHelpers';
import type { TripMapProps } from '../mapTypes';
import GoogleTripMap from './GoogleTripMap';

export type { MapPoint, TripMapProps } from '../mapTypes';
const LeafletTripMap = dynamic(() => import('./LeafletTripMap'), { ssr: false });

export default function TripMap(props: TripMapProps) {
  const state = useSyncExternalStore(subscribeGoogleLoad, getGoogleLoadState, getGoogleServerState);
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  useEffect(() => {
    if (key?.trim()) void loadGoogleMaps().catch(() => {});
  }, [key]);
  const provider = selectMapProvider(key, state);
  if (provider === 'google') return <GoogleTripMap {...props} onError={reportGoogleFailure} />;
  if (provider === 'leaflet') return <LeafletTripMap {...props} />;
  return <div className={props.className ?? 'w-full h-full'} style={{ minHeight: props.minHeight ?? 200 }} role="status" aria-label="地圖載入中" />;
}
