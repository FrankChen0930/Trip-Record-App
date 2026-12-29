'use client';
import Link from 'next/link';
import { PageHead, Card } from '@/components/ui';
import { AuthStatus } from '@/features/auth/components/AuthStatus';
import { ThemeOptions } from '@/components/ThemeSwitcher';
import BottomTabs from '@/components/BottomTabs';
export default function Page(){
 return <main className="ui-page max-w-2xl pb-28 space-y-4">
  <PageHead scene="coast" title="帳號設定" actions={<Link className="ui-glass" href="/">返回首頁</Link>} />
  <AuthStatus />
  <Card><h2 className="text-lg font-bold mb-3">外觀</h2><ThemeOptions compact /></Card>
  <Card><h2 className="text-lg font-bold mb-3">AI 連線</h2><p>查看與撤銷這個帳號的連線授權。</p><Link className="ui-btn ui-btn-soft mt-3" href="/settings/connections">AI 連線設定</Link></Card>
  <BottomTabs />
 </main>;
}
