'use client';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useSessionMutation} from '@/features/auth/useSessionMutation';
import {PREFERENCES} from '@/lib/featureFlags';
import {travelRefreshOptions} from '@/lib/realtimeConfig';
import {preferencesApi} from './api';
import type {PreferenceField,PreferenceValues} from './model';
export function usePreferences(trip:string){
 const client=useQueryClient();
 const query=useQuery({queryKey:['preferences',trip],enabled:PREFERENCES,queryFn:()=>preferencesApi.read(trip),...travelRefreshOptions});
 const shared=useQuery({queryKey:['preferences-shared',trip],enabled:PREFERENCES,queryFn:()=>preferencesApi.shared(trip),...travelRefreshOptions});
 const mutation=useSessionMutation({mutationFn:(v:{personal:boolean;version:number;defaultVersion:number;values:PreferenceValues;share:PreferenceField[]})=>preferencesApi.save(v.personal?null:trip,v.version,v.values,v.share,v.defaultVersion),onSettled:async()=>{await Promise.all([client.invalidateQueries({queryKey:['preferences']}),client.invalidateQueries({queryKey:['preferences-shared']})]);}});
 return {query,shared,mutation};
}
