'use client';
import { Lock, Users } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PREFERENCES } from '@/lib/featureFlags';
import { usePreferences } from './hooks';
import { preferenceFields, type PreferenceField, type PreferenceValues } from './model';
const options: Partial<Record<PreferenceField, string[]>> = {
  pace: ['慢遊', '適中', '緊湊'],
  transport: ['大眾運輸', '步行', '自駕'],
  shopping: ['不安排', '順路逛逛', '購物為主'],
  allowSubgroups: ['可以分組', '一起行動'],
};
const fields = Object.entries(preferenceFields) as [
  PreferenceField,
  string
][];
export default function PreferencesPanel({ trip, writable }: {
  trip: string;
  writable: boolean;
}) {
  const state = usePreferences(trip);
  const [draft, setDraft] = useState<{
    personal: boolean;
    version: number;
    defaultVersion: number;
    values: PreferenceValues;
    share: PreferenceField[];
  } | null>(null);
  const [message, setMessage] = useState('');
  if (!PREFERENCES)
    return null;
  if (state.query.isPending)
    return <p role="status">載入偏好…</p>;
  if (state.query.isError)
    return <p role="alert">偏好載入失敗
      <Button onClick={() => void state.query.refetch()}>重試偏好</Button>
    </p>;
  const data = state.query.data!;
  const edit = (personal: boolean) => { setMessage(''); setDraft({ personal, defaultVersion: data.default_version, version: personal ? data.default_version : data.version, values: { ...(personal ? data.defaults : data.overrides) }, share: personal ? [] : Object.keys(data.shared) as PreferenceField[] }); };
  const updateValue = (key: PreferenceField, value: string) => {
    if (!draft) return;
    const values = { ...draft.values };
    if (value.trim()) values[key] = value;
    else delete values[key];
    setDraft({ ...draft, values, share: !values[key] && !data.defaults[key] ? draft.share.filter(k => k !== key) : draft.share });
  };
  const save = async (v: NonNullable<typeof draft>) => {
    try {
      await state.mutation.mutateAsync(v);
      setDraft(null);
      setMessage('偏好已儲存');
    }
    catch {
      setMessage('儲存失敗，資料可能已更新，請取消後重新編輯。');
    }
  };
  return <details className="shrink-0">
    <summary className="min-h-11 cursor-pointer p-3 font-bold">旅遊偏好設定</summary>
    <Card className="text-sm space-y-3" aria-label="旅遊偏好">
      <h2 className="font-bold">旅遊偏好</h2>
      <p className="flex gap-2">
        <Lock size={18} aria-hidden="true" />
        個人預設僅本人可見。本次覆寫不會修改預設；空白沿用預設。所有欄位均可略過。</p>
      <p>逐欄勾選後儲存，才會分享當下的有效值給本趟同行者；修改個人預設不會自動更新已分享內容。</p>
      <div className="my-2 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={state.mutation.isPending} onClick={() => edit(true)}>編輯個人預設</Button>
        {writable && <Button variant="secondary" disabled={state.mutation.isPending} onClick={() => edit(false)}>編輯本次偏好</Button>}
        <Button
          variant="ghost"
          disabled={state.mutation.isPending || Object.keys(data.shared).length === 0}
          onClick={() => void save({ personal: false, defaultVersion: data.default_version, version: data.version, values: data.overrides, share: [] })}
        >撤銷所有偏好分享</Button>
      </div>
      {!draft && <dl aria-label="我的有效偏好" className="grid gap-1 sm:grid-cols-2">
        {fields.map(([key, label]) => <div key={key}>
          <dt className="flex items-center gap-2">
            {data.shared[key] !== undefined ? <Users aria-label="已分享" size={14} /> : <Lock aria-label="私人" size={14} />}
            {label}</dt>
          <dd>{data.effective[key] ?? '未填'}</dd>
        </div>)}
      </dl>}
      {draft && <form
        className="space-y-3"
        aria-label={draft.personal ? '個人預設表單' : '本次偏好表單'}
        onSubmit={e => { e.preventDefault(); void save(draft); }}
      >
        <h3>{draft.personal ? '私人個人預設' : '本次旅程覆寫'}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map(([key, label]) => <div key={key}>
            <label>{label}
              <Input
                aria-label={label}
                maxLength={500}
                value={draft.values[key] ?? ''}
                placeholder={draft.personal ? '可略過' : data.defaults[key] ?? '未填'}
                onChange={e => updateValue(key, e.target.value)}
              />
            </label>
            {options[key] && <div className="ui-chips" role="group" aria-label={`選擇${label}`}>
              {options[key]!.map(value => <button
                type="button"
                className="ui-chip"
                key={value}
                aria-pressed={draft.values[key] === value}
                onClick={() => updateValue(key, value)}
              >{value}</button>)}
            </div>}
            {!draft.personal && <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                aria-label={`分享${label}`}
                disabled={!draft.values[key] && !data.defaults[key]}
                checked={draft.share.includes(key)}
                onChange={e => setDraft({ ...draft, share: e.target.checked ? [...draft.share, key] : draft.share.filter(k => k !== key) })}
              />
              分享{label}給本趟同行者</label>}
          </div>)}
        </div>
        <div className="flex gap-2">
          <Button disabled={state.mutation.isPending}>{draft.personal ? '儲存個人預設' : '儲存本次偏好'}</Button>
          <Button type="button" variant="ghost" onClick={() => setDraft(null)}>取消偏好編輯</Button>
        </div>
      </form>}
      {message && <p role="status">{message}</p>}
      <section aria-label="同行者分享的偏好" className="mt-3">
        <h3 className="font-bold flex gap-2">
          <Users size={18} aria-hidden="true" />
          同行者分享的偏好</h3>
        {state.shared.isPending ? <p role="status">載入分享偏好…</p> : state.shared.isError ? <p role="alert">分享偏好載入失敗
          <Button onClick={() => void state.shared.refetch()}>重試分享偏好</Button>
        </p> : state.shared.data?.length ? state.shared.data.map(row => <div key={row.member_id}>
          <h4>{row.nickname}</h4>
          <dl>
            {fields.filter(([key]) => row.values[key] !== undefined).map(([key, label]) => <div key={key}>
              <dt>{label}</dt>
              <dd>{row.values[key]}</dd>
            </div>)}
          </dl>
        </div>) : <p>尚無分享偏好</p>}
      </section>
    </Card>
  </details>;
}
