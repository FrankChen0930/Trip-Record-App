'use client';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, Badge, Avatar } from '@/components/ui';
import { membershipsApi, type CurrentMembership } from '@/features/memberships/api';
import { managementApi, type RosterMember, type GroupRelation } from './api';
import { membershipEnabled, useMembership } from './hooks';
import { canManage, canManageGroup, canRemoveGroupMember, memberStatusLabel } from './model';
import { ManagementShell, Loading, Failure, Confirmation, LegacyTriagePanel, StorageUsagePanel, AddExistingMember } from './ui';
import Invitations from './Invitations';
import { Users, Mail, UserRoundCheck, HardDrive, Layers, ClipboardList } from 'lucide-react';
import Approvals from './Approvals';

const sectionIcons = { members: Users, groups: Layers, invitations: Mail, pending: UserRoundCheck, legacy: ClipboardList, usage: HardDrive };
const sections = { members: '成員管理', groups: '朋友圈管理', invitations: '邀請管理', pending: '待審核', legacy: '待整理', usage: '儲存用量' };
export default function Management() {
  const current = useMembership();
  const cache = useQueryClient();
  const params = useSearchParams();
  const section = params.get('section') ?? '';
  if (!membershipEnabled) return <ManagementShell title="管理中心"><p>此功能尚未開放。</p></ManagementShell>;
  if (current.isError) return <ManagementShell title="管理中心"><Failure retry={current.refetch} /></ManagementShell>;
  if (current.isPending) return <ManagementShell title="管理中心"><Loading /></ManagementShell>;
  if (!canManage(current.data)) return <ManagementShell title="管理中心"><p role="alert">你沒有管理權限。</p></ManagementShell>;
  const me = current.data!;
  const title = sections[section as keyof typeof sections] ?? '管理中心';
  const cachedRoster = cache.getQueryData?.<{ members: RosterMember[]; groups: { id: string }[]; relations: GroupRelation[] }>(['phase1', me.id, 'roster']);
  const cachedInvites = cache.getQueryData?.<{ groupId: string }[]>(['phase1', me.id, 'invites']);
  const cachedPending = cache.getQueryData?.<unknown[]>(['phase1', me.id, 'pending']);
  const cachedUsage = cache.getQueryData?.<{ total: { photoCount: number } }>(['phase1', me.id, 'usage']);
  const counts: Record<string, number | undefined> = {
    members: cachedRoster?.members.filter(member => member.id === me.id || cachedRoster.relations.some(relation => relation.member_id === member.id && cachedRoster.groups.some(group => group.id === relation.group_id))).length,
    groups: cachedRoster?.groups.length,
    invitations: cachedInvites?.filter(invite => canManageGroup(me, invite.groupId)).length,
    pending: cachedPending?.length,
    usage: cachedUsage?.total.photoCount,
  };
  return (
    <ManagementShell title={title}>
      <nav className={section ? 'ui-chips' : 'mgmt-nav'} aria-label="管理項目">
        {Object.entries(sections).filter(([key]) => key !== 'usage' || me.platformRole === 'owner').map(([key, label]) => {
          const Icon = sectionIcons[key as keyof typeof sectionIcons];
          return <Link
            className={section ? 'ui-chip' : 'mgmt-overview-tile'}
            aria-current={section === key ? 'page' : undefined}
            key={key}
            href={`/manage?section=${key}`}>
            <span className="ui-bubble"><Icon aria-hidden="true" /></span><span>{label}</span>{counts[key] !== undefined && <strong className="ui-num mgmt-tile-count">{counts[key]}{key === 'usage' ? ' 張' : ''}</strong>}
          </Link>;
        })}
      </nav>
      {!section ? <p className="mgmt-muted">管理成員與邀請，讓旅伴順利加入。</p>
        : section === 'invitations' ? <Invitations me={me} />
          : section === 'pending' ? <Approvals me={me} />
            : ['members', 'groups'].includes(section) ? <Roster me={me} groupsOnly={section === 'groups'} />
              : section === 'usage' && me.platformRole === 'owner' ? <StorageUsagePanel me={me} />
                : section === 'legacy' ? <LegacyTriagePanel me={me} />
                  : <p role="alert">沒有此管理項目的權限。</p>}
    </ManagementShell>
  );
}
function Roster({ me, groupsOnly }: { me: CurrentMembership; groupsOnly: boolean }) {
  const client = useQueryClient();
  const roster = useQuery({
    queryKey: ['phase1', me.id, 'roster'], queryFn: async () => {
      const operation = captureSessionOperation();
      const members = await operation.run(() => managementApi.members());
      const groups = await operation.run(() => managementApi.groups());
      const relations = await operation.run(() => managementApi.relations());
      return { members, groups: groups.filter(g => canManageGroup(me, g.id)), relations };
    }, retry: false
  });
  const [action, setAction] = useState<{ message: string; run: () => Promise<unknown> } | null>(null);
  const [notice, setNotice] = useState('');
  const [remainingTrips, setRemainingTrips] = useState<string[]>([]);
  const mutation = useMutation({
    mutationFn: async () => action?.run(), onSuccess: async result => {
      setAction(null);
      setRemainingTrips(result && typeof result === 'object' && 'remainingTripIds' in result ? result.remainingTripIds as string[] : []);
      setNotice(result && typeof result === 'object' && 'remainingTripIds' in result ? `已退出朋友圈，歷史紀錄保留。仍有 ${(result.remainingTripIds as string[]).length} 趟可見旅程的獨立同行資格，請由對應主辦人另行確認與撤銷；其他非可見旅程資格不在此統計。` : '已更新。');
      await client.invalidateQueries({ queryKey: ['phase1'] });
    }
  });
  if (roster.isPending) return <Loading />;
  if (roster.isError) return <Failure retry={roster.refetch} />;
  const { members, groups, relations } = roster.data;
  const allowed = members.filter(m => m.id === me.id || relations.some(r => r.member_id === m.id && groups.some(g => g.id === r.group_id)));
  function ask(message: string, run: () => Promise<unknown>) { const operation = captureSessionOperation(); mutation.reset(); setAction({ message, run: () => operation.run(run) }); }
  function memberCard(member: RosterMember, relation?: GroupRelation) {
    const own = member.id === me.id;
    const status = own ? me.status : member.user_id ? null : 'unbound';
    return <Card key={member.id}>
      <div className="flex flex-wrap items-center gap-2">
        <Avatar
          id={member.id}
          name={member.nickname || '未命名成員'}
          size={44} />
        <h3>{member.nickname || '未命名成員'}</h3>
        <Badge tone={status === 'unbound' ? 'warning' : 'neutral'}>{memberStatusLabel(member, me)}</Badge>
        {own && me.platformRole === 'owner' && <Badge>平台擁有者</Badge>}{relation?.role === 'admin' && <Badge>朋友圈管理員</Badge>}</div>
      <p className="mgmt-muted">{groups.filter(g => relations.some(r => r.group_id === g.id && r.member_id === member.id)).map(g => g.name).join('、') || '沒有管理範圍內的朋友圈'}</p>
      {status === 'unbound' && <p>歷史成員，尚未綁定帳號。紀錄保留，不提供刪除。</p>}
      <div className="mgmt-actions">{me.platformRole === 'owner' && !own && member.user_id && <><Button
        variant="secondary"
        onClick={() => ask('停權會取消所有一般存取權，確定停權？', () => membershipsApi.setMemberStatus(member.id, 'suspended'))}>停權</Button><Button
          variant="secondary"
          onClick={() => ask('確定恢復此帳號為使用中？', () => membershipsApi.setMemberStatus(member.id, 'active'))}>恢復</Button><Button
            variant="secondary"
            onClick={() => ask('封存後無法登入使用，歷史紀錄保留。確定封存？', () => membershipsApi.setMemberStatus(member.id, 'archived'))}>封存</Button></>}
        {relation && me.platformRole === 'owner' && (relation.role === 'admin' || !!member.user_id) && <Button
          variant="secondary"
          onClick={() => ask(`確定${relation.role === 'admin' ? '解除' : '任命'}朋友圈管理員？任命僅限已綁定且使用中的帳號。`, () => membershipsApi.setGroupAdmin(relation.group_id, member.id, relation.role !== 'admin'))}>{relation.role === 'admin' ? '解除管理員' : '任命管理員'}</Button>}
        {relation && canRemoveGroupMember(me, relation.group_id, member.id, relation.role) && <Button
          variant="secondary"
          onClick={() => ask('移除朋友圈關係後，歷史同行與帳務保留；獨立同行資格需另外撤銷。確定繼續？', () => membershipsApi.removeGroupMember(relation.group_id, member.id))}>{own ? '退出朋友圈' : '移出朋友圈'}</Button>}</div>
    </Card>;
  }
  return <><p>名冊僅顯示管理範圍內可見的成員。其他成員的狀態與平台角色尚無查詢介面，不以舊管理員角色推測。</p>{notice && <p role="status">{notice}</p>}{remainingTrips.map(id => <Link
    key={id}
    className="mgmt-link"
    href={`/trip/${id}`}>仍有同行資格的旅程 {id}</Link>)}{mutation.isError && <p role="alert">{mutation.error.message}</p>}
    {groupsOnly ? groups.map(g => <section className="mgmt-list" key={g.id}>
      <h2>{g.name}</h2>
      {members.filter(m => relations.some(r => r.group_id === g.id && r.member_id === m.id)).map(m => memberCard(m, relations.find(r => r.group_id === g.id && r.member_id === m.id)))}
      <Link className="mgmt-link" href={`/manage?section=invitations&group=${g.id}`}>邀請成員加入</Link>
      <AddExistingMember
        me={me}
        groupId={g.id}
        members={members} />
    </section>) : <div className="mgmt-list">{allowed.map(m => memberCard(m))}</div>}
    {(groupsOnly ? groups : allowed).length === 0 && <p>目前管理範圍內沒有可見紀錄。</p>}{action && <Confirmation
      message={action.message}
      busy={mutation.isPending}
      onClose={() => setAction(null)}
      onConfirm={() => mutation.mutate()} />}</>;
}
