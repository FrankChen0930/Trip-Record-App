-- Coordinator only, layer C. Run both SELECTs at the same snapshot/time under
-- the exact authenticated trial actor used by count-trial-trips.mjs (asActor
-- from scripts/local/verify-support.mjs). Do not execute as postgres/service_role.
-- Existing role/JWT setup is coordinator-owned; this file contains SELECT only.
-- No names, emails, trip titles, UUIDs or private content are returned.
WITH raw AS (SELECT id FROM public.trips),
summary AS (SELECT id FROM public.app_trip_summaries())
SELECT current_timestamp AS observed_at,
       (SELECT count(*) FROM raw) AS script_readable_trip_rows,
       (SELECT count(*) FROM summary) AS home_all_visible_summaries,
       (SELECT count(DISTINCT id) FROM summary) AS home_distinct_trip_ids,
       (SELECT count(*) FROM summary WHERE id NOT IN (SELECT id FROM raw)) AS summary_only,
       (SELECT count(*) FROM raw WHERE id NOT IN (SELECT id FROM summary)) AS raw_only;

WITH raw AS (SELECT id, group_id, lifecycle, manual_lifecycle, organizer_member_id FROM public.trips),
summary AS (SELECT id FROM public.app_trip_summaries()),
sets AS (SELECT coalesce(r.id, s.id) AS id, r.id IS NOT NULL AS raw_readable,
                s.id IS NOT NULL AS home_visible, r.group_id,
                r.lifecycle, r.manual_lifecycle, r.organizer_member_id
         FROM raw r FULL JOIN summary s ON r.id = s.id)
SELECT 'trip-' || substr(md5(id::text), 1, 12) AS anonymous_trip,
       raw_readable, home_visible, public.app_trip_role(id) AS caller_role,
       CASE WHEN raw_readable THEN organizer_member_id = public.app_current_member_id() END AS organized_by_caller,
       CASE WHEN group_id IS NOT NULL THEN 'group-' || substr(md5(group_id::text), 1, 12) END AS anonymous_group,
       lifecycle, manual_lifecycle
FROM sets ORDER BY anonymous_trip;
