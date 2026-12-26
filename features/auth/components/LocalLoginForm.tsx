'use client';
import { useState, type FormEvent } from 'react';
import { Button, Input } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { authApi } from '../api';
export default function LocalLoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await authApi.signInLocal(email, password);
      if (error) throw error;
      setPassword('');
      toast('本機合成帳號已登入', 'success');
    } catch { toast('本機登入失敗，請確認合成帳號與密碼', 'error'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="flex flex-col gap-3">

    <p className="text-sm font-bold" style={{ color: 'var(--color-ink)' }}>本機測試登入（合成帳號）</p>

    <label className="ui-field" style={{ color: 'var(--color-ink-muted)' }}>合成帳號信箱
      <Input
        type="email"
        required
        autoComplete="username"
        value={email}
        onChange={e => setEmail(e.target.value)} />
    </label>

    <label className="ui-field" style={{ color: 'var(--color-ink-muted)' }}>本次本機密碼
      <Input
        type="password"
        required
        autoComplete="current-password"
        value={password}
        onChange={e => setPassword(e.target.value)} />
    </label>

    <Button type="submit" disabled={busy}>{busy ? '登入中…' : '本機登入'}</Button>
  </form>;
}
