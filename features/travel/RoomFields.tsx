'use client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
export interface RoomDraft {
  name: string;
  room_type: string;
  amount: string;
  member_ids: string[];
}
export function RoomFields({ rooms, onChange, members }: {
  rooms: RoomDraft[];
  onChange: (rooms: RoomDraft[]) => void;
  members: {
    id: string;
    nickname: string;
  }[];
}) {
  const patch = (i: number, value: Partial<RoomDraft>) => onChange(rooms.map((r, n) => n === i ? { ...r, ...value } : r));
  return <fieldset className="travel-form">
    <legend>選用分房分攤</legend>
    <p className="text-sm">留空則全體住宿成員平分。啟用時每人須分配一間房，各房價格合計須等於住宿總價；房價包含本次所有晚數。</p>
    {rooms.map((room, i) => <fieldset className="rounded-xl p-3 space-y-2 bg-[var(--color-surface-muted)]" key={i}>
      <legend>房間 {i + 1}</legend>
      <label className="block">房間名稱<Input
        value={room.name}
        maxLength={100}
        onChange={e => patch(i, { name: e.target.value })}
        required
      /></label>
      <label className="block">房型<Input
        value={room.room_type}
        maxLength={100}
        onChange={e => patch(i, { room_type: e.target.value })}
      /></label>
      <label className="block">各房原幣價格<Input
        inputMode="decimal"
        value={room.amount}
        onChange={e => patch(i, { amount: e.target.value })}
        required
      /></label>
      <fieldset>
        <legend>入住成員</legend>
        {members.map(m => <label className="block py-2" key={m.id}>
          <input
            type="checkbox"
            checked={room.member_ids.includes(m.id)}
            onChange={e => patch(i, { member_ids: e.target.checked ? [...room.member_ids, m.id] : room.member_ids.filter(id => id !== m.id) })}
          />
          {m.nickname}
        </label>)}
      </fieldset>
      <Button
        type="button"
        variant="ghost"
        onClick={() => onChange(rooms.filter((_, n) => n !== i))}
        aria-label={`移除房間 ${i + 1}`}
      >移除房間</Button>
    </fieldset>)}
    <Button
      type="button"
      variant="secondary"
      disabled={rooms.length >= 50}
      onClick={() => onChange([...rooms, { name: '', room_type: '', amount: '', member_ids: [] }])}
    >新增分房</Button>
  </fieldset>;
}
