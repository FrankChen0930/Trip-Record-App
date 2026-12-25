import {supabase} from '@/lib/supabase/client';
import type {Preferences,PreferenceField,PreferenceValues,SharedPreference} from './model';
export const preferencesApi={
 async read(trip:string):Promise<Preferences>{
 const {data,error}=await supabase.rpc('app_preferences_read',{p_trip:trip});
 if(error)throw new Error(error.message);if(!data)throw new Error('偏好讀取失敗');return data;
 },
 async shared(trip:string):Promise<SharedPreference[]>{
 const {data,error}=await supabase.rpc('app_preferences_shared',{p_trip:trip});
 if(error)throw new Error(error.message);if(!data)throw new Error('分享偏好讀取失敗');return data;
 },
 async save(trip:string|null,version:number,values:PreferenceValues,share:PreferenceField[],defaultVersion:number):Promise<Preferences>{
 const {data,error}=await supabase.rpc('app_preferences_write',{p_trip:trip,p_version:version,p_values:values,p_share:share,p_default_version:defaultVersion});
 if(error)throw new Error(error.message);if(!data)throw new Error('偏好儲存失敗');return data;
 }
};
