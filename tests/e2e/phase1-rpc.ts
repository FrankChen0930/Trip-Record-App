import { id, type Row } from './seed.ts';
/** Synthetic batch-A model only. Database correctness is covered by test:db. */
export function phase1Rpc(tables: Record<string, Row[]>, current: () => Row | undefined, userId: () => string | null, next: () => string) {
  const invitations: Row[] = [], applications: Row[] = [];
  const tokens = new Map<string, Row>();
  const currentGroups = () => tables.group_members.filter(g => g.member_id === current()?.id);
  const admin = (group: unknown) => current()?.platform_role === 'owner' || currentGroups().some(g => g.group_id === group && g.role === 'admin');
  const error = (message: string): never => { throw { code: 'P0001', message }; };
  const live = (invite?: Row) => {
    if (!invite) return error('INVITE_INVALID');
    if (invite.revokedAt) return error('INVITE_REVOKED');
    if (Date.parse(String(invite.expiresAt)) <= Date.now()) return error('INVITE_EXPIRED');
    return invite;
  };
  const join = (invite: Row, applicant: string) => {
    const invitation = live(invite);
    if (Number(invitation.usedCount) >= Number(invitation.maxUses)) return error('INVITE_FULL');
    let member = tables.trip_members.find(m => m.user_id === applicant);
    if (!member) { member = { id: next(), nickname: '合成新旅伴', user_id: applicant, status: 'active', platform_role: 'member', role: 'member', created_at: new Date().toISOString() }; tables.trip_members.push(member); }
    if (member.status !== 'active') return error('MEMBER_INACTIVE');
    if (invitation.targetType !== 'trip' && !tables.group_members.some(g => g.member_id === member!.id && g.group_id === invitation.groupId)) tables.group_members.push({ id: next(), member_id: member.id, group_id: invitation.groupId, role: 'member' });
    if (invitation.targetType !== 'group' && !tables.trip_participants.some(p => p.member_id === member!.id && p.trip_id === invitation.tripId)) tables.trip_participants.push({ member_id: member.id, trip_id: invitation.tripId, kind: 'group_member' });
    invitation.usedCount = Number(invitation.usedCount) + 1;
    return { status: 'joined', memberId: member.id };
  };
  function approve(applicationId: unknown) {
    const application = applications.find(a => a.id === applicationId);
    if (!application || application.status !== 'pending') return error('APPLICATION_NOT_PENDING');
    const invite = invitations.find(i => i.id === application.invitation_id)!;
    if (!admin(invite.groupId)) return error('INVITE_FORBIDDEN');
    const result = join(invite, String(application.applicant));
    application.status = 'approved';
    return result;
  }
  const tripRole = (tripId: unknown) => {
    const me = current(), trip = tables.trips.find(t => t.id === tripId);
    if (!me || me.status !== 'active' || !trip) return 'none';
    if (trip.organizer_member_id === me.id) return 'organizer';
    if (tables.trip_participants.some(p => p.trip_id === tripId && p.member_id === me.id)) return 'participant';
    return trip.visibility !== 'private' && tables.group_members.some(g => g.member_id === me.id && g.group_id === trip.group_id) ? 'spectator' : 'none';
  };
  return (name: string, args: Row): { data?: unknown; error?: unknown } | null => {
    if (!name.startsWith('app_') || name === 'app_list_members') return null;
    try {
      let data: unknown = null;
      const me = current();
      if (name === 'app_formal_itinerary') data = tables.trip_itinerary.filter(i=>!i.deleted_at&&i.trip_id===args.p_trip && (!i.plan_id || i.plan_id===tables.trips.find(t=>t.id===args.p_trip)?.active_plan_id));
      else if (name === 'app_pretrip_items') data = tables.trip_itinerary.filter(i=>!i.deleted_at&&i.trip_id===args.p_trip&&i.item_type==='activity');
      else if (name === 'app_formal_itineraries') data = tables.trip_itinerary.filter(i=>!i.deleted_at&&(args.p_trips as string[]).includes(String(i.trip_id)) && (!i.plan_id || i.plan_id===tables.trips.find(t=>t.id===i.trip_id)?.active_plan_id));
      else if (name === 'app_pretrip_voters') data = tables.trip_participants.filter(p=>p.trip_id===args.p_trip).flatMap(p=>{const m=tables.trip_members.find(m=>m.id===p.member_id);return m?.user_id&&m.status==='active'?[{member_id:m.id,nickname:m.nickname}]:[];});
      else if (name === 'app_pretrip_write') {
        const trip=tables.trips.find(t=>t.id===args.p_trip)!, payload=args.p_data as Row, action=args.p_action;
        if (!['organizer','participant'].includes(tripRole(trip.id)) || !['planning','ongoing'].includes(String(trip.lifecycle))) return error('PRETRIP_FORBIDDEN');
        if (trip.version!==args.p_expected_version) return error('TRIP_VERSION_CONFLICT');
        let result: unknown=null;
        if (action==='candidate') {
          result=next();tables.trip_bucket_list.push({id:result,trip_id:trip.id,title:payload.title,category:payload.category,price:payload.price,address:payload.address,lat:payload.lat,lng:payload.lng,link:payload.sourceUrl,intent:payload.intent});
          tables.candidate_private_notes.push({trip_id:trip.id,candidate_id:result,member_id:me!.id,note:payload.privateNote,source_url:payload.privateSourceUrl});
        } else if(action==='vote') {
          tables.candidate_votes=tables.candidate_votes.filter(v=>v.candidate_id!==payload.candidateId||v.member_id!==me!.id);
          if(payload.preference!==null) tables.candidate_votes.push({trip_id:trip.id,candidate_id:payload.candidateId,member_id:me!.id,preference:payload.preference});
        } else if(action==='create_plan') {
          if(tables.trip_plans.filter(p=>p.trip_id===trip.id).length>=3) return error('PLAN_LIMIT');
          result=next();tables.trip_plans.push({id:result,trip_id:trip.id,name:payload.name});
          if(!trip.active_plan_id){trip.active_plan_id=result;tables.trip_itinerary.filter(i=>i.trip_id===trip.id&&i.item_type==='activity').forEach(i=>i.plan_id=result);}
        } else if(action==='place') {
          const c=tables.trip_bucket_list.find(c=>c.id===payload.candidateId)!;result=next();
          let planId=payload.planId??trip.active_plan_id;
          if(!planId){planId=next();tables.trip_plans.push({id:planId,trip_id:trip.id,name:'正式方案'});trip.active_plan_id=planId;tables.trip_itinerary.filter(i=>i.trip_id===trip.id&&i.item_type==='activity'&&!i.plan_id).forEach(i=>i.plan_id=planId);}
          tables.trip_itinerary.push({id:result,trip_id:trip.id,plan_id:planId,candidate_id:c.id,day:payload.day,start_time:payload.time??null,location:c.title,item_type:'activity',note:c.note,map_url:c.link,lat:c.lat,lng:c.lng,place_id:c.place_id,transport_type:trip.default_transport});
        } else if(action==='unplace') tables.trip_itinerary.filter(i=>i.id===payload.itemId).forEach(i=>Object.assign(i,{deleted_at:new Date().toISOString(),deleted_by:me!.id}));
        else if(action==='apply') {
          if(trip.organizer_member_id!==me!.id) return error('ORGANIZER_REQUIRED');
          tables.trip_plan_snapshots.push({id:next(),trip_id:trip.id,plan_id:trip.active_plan_id,version:trip.version,created_at:new Date().toISOString(),items:structuredClone(tables.trip_itinerary.filter(i=>!i.deleted_at&&i.plan_id===trip.active_plan_id))});trip.active_plan_id=payload.planId;
        } else if(action==='create_list') {result=next();tables.candidate_lists.push({id:result,trip_id:trip.id,name:payload.name});}
        else if(action==='list_add') tables.candidate_list_items.push({trip_id:trip.id,list_id:payload.listId,candidate_id:payload.candidateId});
        else if(action==='list_remove') tables.candidate_list_items=tables.candidate_list_items.filter(l=>l.list_id!==payload.listId||l.candidate_id!==payload.candidateId);
        else return error('UNSUPPORTED_PRETRIP_ACTION');
        trip.version=Number(trip.version)+1;data={id:result,version:trip.version};
      }
      else if (name === 'app_claim_member_by_verified_email') data = 'INVITATION_REQUIRED';
      else if (name === 'app_current_membership') data = me ? { id: me.id, nickname: me.nickname, status: me.status, platformRole: me.platform_role, groups: currentGroups().map(g => ({ groupId: g.group_id, role: g.role })) } : null;
      else if (name === 'app_create_invitation') {
        const target = args.p_target as Row;
        if (!admin(target.groupId)) return error('INVITE_FORBIDDEN');
        const inviteId = next(), token = `synthetic-invite-${inviteId}`;
        const invite = { id: inviteId, targetType: target.type, groupId: target.groupId, tripId: target.tripId ?? null, mode: args.p_mode, expiresAt: args.p_expires_at, usedCount: 0, maxUses: args.p_max_uses, revokedAt: null, createdAt: new Date().toISOString(), email: args.p_bound_email };
        invitations.push(invite); tokens.set(token, invite); data = { id: inviteId, token };
      } else if (name === 'app_list_invitations') data = invitations.filter(i => admin(i.groupId)).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'email')));
      else if (name === 'app_preview_invitation' || name === 'app_accept_invitation') {
        if (!userId()) return error('AUTH_REQUIRED');
        const invite = live(tokens.get(String(args.p_token)));
        if (name === 'app_preview_invitation') data = { targetType: invite.targetType, mode: invite.mode, expiresAt: invite.expiresAt, available: Number(invite.usedCount) < Number(invite.maxUses) };
        else if (invite.mode === 'email_bound' && invite.email !== 'session@example.test') return error('WRONG_EMAIL');
        else if (invite.mode === 'review') {
          if (Number(invite.usedCount) >= Number(invite.maxUses)) return error('INVITE_FULL');
          let application = applications.find(a => a.invitation_id === invite.id && a.applicant === userId());
          if (!application) { application = { id: next(), invitation_id: invite.id, applicant: userId(), status: 'pending', nickname: '合成申請者', masked_email: 's***@example.test', created_at: new Date().toISOString(), decided_at: null }; applications.push(application); }
          data = { status: application.status, applicationId: application.id };
        } else data = join(invite, userId()!);
      } else if (name === 'app_list_invite_applications') {
        if (!admin(invitations.find(i => i.id === args.p_invitation)?.groupId)) return error('INVITE_FORBIDDEN');
        data = applications.filter(a => a.invitation_id === args.p_invitation).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'applicant')));
      } else if (name === 'app_my_applications') data = applications.filter(a => a.applicant === userId()).map(a => ({ id: a.id, invitation_id: a.invitation_id, status: a.status, created_at: a.created_at, decided_at: a.decided_at }));
      else if (name === 'app_batch_approve_applications') data = (args.p_ids as string[]).map(applicationId => { try { return { id: applicationId, ok: true, result: approve(applicationId) }; } catch (e) { return { id: applicationId, ok: false, error: (e as { message: string }).message }; } });
      else if (name === 'app_approve_application') data = approve(args.p_id);
      else if (name === 'app_reject_application') { const a = applications.find(a => a.id === args.p_id)!; if (!admin(invitations.find(i => i.id === a.invitation_id)?.groupId)) return error('INVITE_FORBIDDEN'); a.status = 'rejected'; }
      else if (name === 'app_revoke_invitation') { const i = invitations.find(i => i.id === args.p_id)!; if (!admin(i.groupId)) return error('INVITE_FORBIDDEN'); i.revokedAt = new Date().toISOString(); }
      else if (name === 'app_trip_role') data = tripRole(args.p_trip);
      else if (name === 'app_trip_summaries') data = tables.trips.filter(t => tripRole(t.id) !== 'none').map(t => ({ id: t.id, name: t.name, start_date: t.start_date, end_date: t.end_date, cover_url: null }));
      else if (name === 'app_trip_shared_content') {
        const trip = tables.trips.find(t => t.id === args.p_trip);
        data = tripRole(args.p_trip) !== 'none' && trip?.visibility === 'group_shared' ? {
          itinerary: tables.trip_itinerary.filter(i => i.trip_id === args.p_trip && i.phase1_shared && i.item_type === 'activity').map(i => ({ id: i.id, day: i.day, startTime: i.start_time, endTime: i.end_time, location: i.location, lat: i.lat, lng: i.lng })), places: [], album: [],
        } : null;
      }
      else if (name === 'app_list_trip_participants') {
        if (!['organizer','participant'].includes(tripRole(args.p_trip))) return error('TRIP_FORBIDDEN');
        data = tables.trip_participants.filter(p => p.trip_id === args.p_trip).map(p => ({ ...p, nickname: tables.trip_members.find(m => m.id === p.member_id)?.nickname }));
      } else if (name === 'app_set_trip_visibility' || name === 'app_add_trip_participant' || name === 'app_remove_trip_participant') {
        const trip = tables.trips.find(t => t.id === args.p_trip)!;
        if (trip.organizer_member_id !== me?.id) return error('ORGANIZER_REQUIRED');
        if (name === 'app_set_trip_visibility') {
          if (args.p_expected_version !== trip.version) return error('TRIP_VERSION_CONFLICT');
          trip.visibility = args.p_visibility; trip.version = Number(trip.version) + 1;
        }
        else if (name === 'app_add_trip_participant') tables.trip_participants.push({ trip_id: trip.id, member_id: args.p_member, kind: 'group_member' });
        else tables.trip_participants = tables.trip_participants.filter(p => p.trip_id !== trip.id || p.member_id !== args.p_member);
      } else if (name === 'app_set_member_status') { if (me?.platform_role !== 'owner') return error('OWNER_REQUIRED'); tables.trip_members.find(m => m.id === args.p_member)!.status = args.p_status; }
      else if (name === 'app_set_group_admin') { if (me?.platform_role !== 'owner') return error('OWNER_REQUIRED'); tables.group_members.find(g => g.member_id === args.p_member && g.group_id === args.p_group)!.role = args.p_admin ? 'admin' : 'member'; }
      else if (name === 'app_remove_group_member') { if (!admin(args.p_group)) return error('INVITE_FORBIDDEN'); tables.group_members = tables.group_members.filter(g => g.group_id !== args.p_group || g.member_id !== args.p_member); data = { remainingTripIds: [], hint: '同行資格需另行確認' }; }
      else return null;
      return { data };
    } catch (e) { return { error: e }; }
  };
}
export function seedPhase1(tables: Record<string, Row[]>) {
  for (const member of tables.trip_members) { member.status = 'active'; member.platform_role = member.id === id(20) ? 'owner' : 'member'; }
  tables.trip_members.push({ id: id(24), nickname: '合成歷史旅伴', user_id: null, status: 'unbound', platform_role: 'member', role: 'member' });
  tables.group_members.push({ id: id(35), member_id: id(24), group_id: id(10) });
  for (const group of tables.group_members) group.role = group.member_id === id(21) ? 'admin' : 'member';
  for (const trip of tables.trips) { trip.organizer_member_id = id(21); trip.visibility = 'limited'; }
  tables.trip_participants = [{ trip_id: id(40), member_id: id(21), kind: 'group_member' }];
}
