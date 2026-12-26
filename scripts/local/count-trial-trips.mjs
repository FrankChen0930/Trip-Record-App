// Read-only count under the trial member's RLS identity. Coordinator runs this
// before and after real-local suites; it never reads a password file or changes data.
import { entry, options, status, sql } from './common.mjs';
import { asActor } from './verify-support.mjs';
export function countTrialTrips(o) {
  const s = status(o.layer);
  const rows = JSON.parse(sql(s.DB_URL, "select coalesce(json_agg(json_build_object('user',user_id,'email',email)),'[]'::json) from trip_members where email='alpha.demo@example.test' and user_id is not null;", { readonly: true }));
  if (rows.length !== 1) throw new Error('LOCAL_TRIAL_MEMBER_REQUIRED');
  const count = Number(asActor(s, rows[0], 'select count(*) from trips;'));
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('LOCAL_TRIAL_COUNT');
  console.log(`LOCAL_TRIAL_TRIPS ${count}`);
}
entry({url:import.meta.url,run:()=>countTrialTrips(options())});
