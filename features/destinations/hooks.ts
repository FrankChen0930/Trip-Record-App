'use client';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useTrip} from '@/features/trips/hooks/useTrip';
import {useSessionMutation} from '@/features/auth/useSessionMutation';
import {DESTINATIONS} from '@/lib/featureFlags';
import {travelRefreshOptions} from '@/lib/realtimeConfig';
import {destinationsApi,type DestinationSettings} from './api';
export function useDestinations(trip:string|undefined){
 const client=useQueryClient();
 const tripQuery=useTrip(trip);
 const query=useQuery({queryKey:['destinations',trip,tripQuery.data?.version],enabled:DESTINATIONS&&!!trip,queryFn:()=>destinationsApi.read(trip!),...travelRefreshOptions});
 const mutation=useSessionMutation({mutationFn:(v:DestinationSettings)=>destinationsApi.save(trip!,v),onSettled:async()=>{await Promise.all([client.invalidateQueries({queryKey:['destinations',trip]}),client.invalidateQueries({queryKey:['trip',trip]})]);}});
 // Selection is UI context shared across plan/expense, not a stored trip mutation.
 const selection=useQuery({queryKey:['destination-selection',trip],queryFn:()=>0,initialData:0,staleTime:Infinity});
 const index=Math.min(selection.data,Math.max(0,(query.data?.segments.length??1)-1));
 return {query,mutation,index,segment:query.data?.segments[index],select:(n:number)=>client.setQueryData(['destination-selection',trip],n)};
}
