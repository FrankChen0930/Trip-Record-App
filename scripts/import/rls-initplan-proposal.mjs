/** Proposal text only. Importing this module never connects to a database. */
export const proposalSQL = `
create or replace function public.app_current_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
 select case when count(*)=1 then (array_agg(m.id))[1] end
 from public.trip_members m where m.user_id=(select auth.uid())
$$;
create or replace function public.app_is_active_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_members
 where id=(select public.app_current_member_id()) and status='active')
$$;
`;

// Exact reviewed-chain definitions; a real database must additionally compare its
// captured definitions/ACL/owners/config before and after any authorized trial.
export const rollbackSQL = `
create or replace function public.app_current_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
 select case when count(*)=1 then (array_agg(m.id))[1] end
 from public.trip_members m where m.user_id=auth.uid()
$$;
create or replace function public.app_is_active_member() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.trip_members where id=public.app_current_member_id() and status='active')
$$;
`;
