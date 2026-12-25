export const preferenceFields = {
 pace:'節奏',departAfter:'出發時段',returnBefore:'返回時段',dailyPlaceCount:'每日景點數',
 walkingMinutes:'步行接受度',transport:'交通偏好',queueMinutes:'排隊容忍',dietaryNeeds:'飲食需求',
 shopping:'購物',dailyBudget:'每日預算（含幣別）',allowSubgroups:'是否分組',freeMinutes:'自由活動',rainBackup:'雨天備案',
} as const;
export type PreferenceField=keyof typeof preferenceFields;
export type PreferenceValues=Partial<Record<PreferenceField,string>>;
export interface Preferences {default_version:number;version:number;defaults:PreferenceValues;overrides:PreferenceValues;effective:PreferenceValues;shared:PreferenceValues}
export interface SharedPreference {member_id:string;nickname:string;values:PreferenceValues}
