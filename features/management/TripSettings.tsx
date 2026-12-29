'use client';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { membershipsApi } from '@/features/memberships/api';
import type { Visibility } from '@/lib/authz/types';
import { Avatar, Badge, Disclosure } from '@/components/ui';
import { Button, Card } from '@/components/ui';
import { managementApi } from './api';
import { membershipEnabled, useMembership } from './hooks';
import { Loading, Failure, ManagementShell, Confirmation } from './ui';
import LifecycleControls from '@/features/records/LifecycleControls';
import ExistingTripInvitation from './ExistingTripInvitation';
export default function TripSettings({ tripId }: { tripId: string }) {
  const membership = useMembership();
  const active = membership.data?.status === 'active';
  const role = useQuery({ queryKey: ['phase1', membership.data?.id, 'settings-role', tripId], queryFn: () => membershipsApi.tripRole(tripId), enabled: membershipEnabled && active, retry: false });
  if (!membershipEnabled) return <ManagementShell title="旅程設定" backHref={`/trip/${tripId}`}><p>此功能尚未開放。</p></ManagementShell>;
  if (membership.isError || role.isError) return <ManagementShell title="旅程設定" backHref={`/trip/${tripId}`}><Failure retry={() => { void membership.refetch(); void role.refetch(); }} /></ManagementShell>;
  if (membership.isPending || (active && role.isPending)) return <ManagementShell title="旅程設定" backHref={`/trip/${tripId}`}><Loading /></ManagementShell>;
  // Owner/group admin never inherit organizer access (spec §1.2).
  if (!active || role.data !== 'organizer') return <ManagementShell title="旅程設定" backHref={`/trip/${tripId}`}><p role="alert">僅旅程主辦人可以管理同行名單與公開範圍。</p></ManagementShell>;
  return <ManagementShell title="旅程設定" backHref={`/trip/${tripId}`}><TripControls tripId={tripId} memberId={membership.data!.id} /></ManagementShell>;
}
export function TripControls({ tripId, memberId, peopleOnly=false }: { tripId: string; memberId: string; peopleOnly?: boolean }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState('');
  const [action, setAction] = useState<{ message: string; run: () => Promise<unknown> } | null>(null);
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['phase1', memberId, 'trip-settings', tripId], queryFn: async () => {
      const operation = captureSessionOperation();
      const participants = await operation.run(() => membershipsApi.participants(tripId));
      const trip = (await operation.run(() => managementApi.trips())).find(t => t.id === tripId);
      if (!trip) throw new Error('旅程不存在或沒有權限。');
      return { trip, participants, members: await operation.run(() => managementApi.members()), relations: await operation.run(() => managementApi.relations()) };
    }, retry: false
  });
  const mutation = useMutation({ mutationFn: async () => action?.run(), onSuccess: async () => { setAction(null); setSelected(''); setNotice('已更新。'); await client.invalidateQueries({ queryKey: ['phase1'] }); await client.invalidateQueries({queryKey:['travel-mates']}); } });
  function ask(message: string, run: () => Promise<unknown>) { const operation = captureSessionOperation(); mutation.reset(); setAction({ message, run: () => operation.run(run) }); }
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failure retry={query.refetch} />;
  const { trip, participants, members, relations } = query.data;
  const candidates = members.filter(m => !participants.some(p => p.member_id === m.id) && relations.some(r => r.group_id === trip.group_id && r.member_id === m.id));
  return (
    <>
      <div className="settings-layout">
        {!peopleOnly && <nav className="settings-nav ui-chips" aria-label="旅程設定區塊">
          <a className="ui-chip" href="#trip-state">旅程狀態</a>
          <a className="ui-chip" href="#trip-visibility">公開範圍</a>
          <a className="ui-chip" href={`/trip/${tripId}/mates`}>旅伴與邀請</a>
        </nav>}
        <div className="mgmt-list min-w-0">
          {!peopleOnly && <section id="trip-state">
            <LifecycleControls tripId={tripId} />
          </section>}
          {mutation.isError && <p role="alert">{mutation.error.message}</p>}
          {notice && <p role="status">{notice}</p>}
          {!peopleOnly && <>
          <Card id="trip-visibility">
            <h2>公開範圍</h2>
            <label>旅程可見性
              <select
                value={trip.visibility}
                onChange={e => {
                  const visibility = e.target.value as Visibility;
                  ask(visibility === 'group_shared' ? '群組分享會讓後加入朋友圈的人回看可分享的歷史行程、景點與相簿；不授予同行、帳務、票券或編輯權。確定變更？' : '確定變更旅程公開範圍？', () => membershipsApi.setVisibility(tripId, visibility, trip.version));
                }}>
                <option value="private">私人旅程</option>
                <option value="limited">有限公開</option>
                <option value="group_shared">群組分享</option>
              </select>
            </label>
          </Card>
          </>}
          {peopleOnly ? <>
          <Card id="trip-people" className="settings-participants">
            <h2>旅程參與者</h2>
            <div className="settings-participant-list">
              {participants.map(p => (
                <div key={p.member_id} className="settings-participant-row">
                  <Avatar id={p.member_id} name={p.nickname || '未命名成員'} size={44} />
                  <div className="settings-participant-info">
                    <h3>{p.nickname || '未命名成員'}</h3>
                    <div className="settings-participant-badges">
                      <Badge tone="neutral">{p.kind === 'unbound' ? '未綁定歷史成員' : p.kind === 'cross_group' ? '跨朋友圈同行' : p.kind === 'one_off' ? '單次同行' : '朋友圈同行'}</Badge>
                      {p.member_id === memberId && <Badge>主辦人</Badge>}
                    </div>
                  </div>
                  {p.member_id !== memberId && (
                    <Button
                      variant="ghost"
                      className="settings-remove-participant"
                      onClick={() => ask('移除獨立同行資格，歷史帳務與紀錄保留。確定移除？', () => membershipsApi.removeParticipant(tripId, p.member_id))}>
                      移除同行者
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <h2>加入既有成員</h2>
            <label>同朋友圈成員<select value={selected} onChange={e => setSelected(e.target.value)}><option value="">請選擇</option>{candidates.map(m => <option key={m.id} value={m.id}>{m.nickname || '未命名成員'}</option>)}</select></label>
            <Disclosure summary="加入同行者的規則">
              <p>僅能加入使用中／未綁定者，由伺服器再次驗證；跨朋友圈需指定既有成員的旅程邀請，不提供全站搜尋。</p>
            </Disclosure>
            <Button
              disabled={!selected}
              onClick={() => ask('確定將此成員加入同行名單？', () => membershipsApi.addParticipant(tripId, selected))}>加入同行者</Button>
          </Card>
          <section id="trip-invite">
            {trip.group_id && <ExistingTripInvitation
              tripId={tripId}
              groupId={trip.group_id}
              members={members.filter(m => !!m.user_id && m.id !== memberId && !participants.some(p => p.member_id === m.id) && !relations.some(r => r.group_id === trip.group_id && r.member_id === m.id))} />}
          </section>
          </> : <a className="ui-btn ui-btn-soft" href={`/trip/${tripId}/mates`}>管理本趟旅伴與邀請</a>}

        </div>
      </div>
      {action && <Confirmation
        message={action.message}
        busy={mutation.isPending}
        onClose={() => setAction(null)}
        onConfirm={() => mutation.mutate()} />}
    </>
  );
}
