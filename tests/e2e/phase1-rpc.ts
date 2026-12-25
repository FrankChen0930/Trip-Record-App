import { id, type Row } from './seed';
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
      if (name === 'app_claim_member_by_verified_email') data = 'INVITATION_REQUIRED';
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
