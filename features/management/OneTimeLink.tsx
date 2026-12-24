'use client';
import { useState } from 'react';
import { Button, Card } from '@/components/ui';
/** The parent owns the ephemeral token and must discard it on dismissal/unmount. */
export default function OneTimeLink({ token, onDismiss }: { token: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const link = `${window.location.origin}/invite/${token}`;
  return <Card>
    <h2>請立即複製邀請連結</h2>
    <p>此連結只顯示這一次，關閉後無法再次查看。請只分享給受邀者。</p>
    <p className="mgmt-token" data-testid="one-time-link">{link}</p>
    <div className="mgmt-actions">
      <Button onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true); setError(''); }
        catch { setError('無法複製，請手動選取連結。'); }
      }}>複製連結</Button>
      <Button variant="secondary" onClick={onDismiss}>我已保存，隱藏連結</Button>
    </div>
    {copied && <p role="status">已複製</p>}
    {error && <p role="alert">{error}</p>}
  </Card>;
}
