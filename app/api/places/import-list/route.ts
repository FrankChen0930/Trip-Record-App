import { requireMember, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { fetchGoogleMapsList } from '@/lib/googleList';

// Google Maps 已儲存清單匯入代理：貼分享連結 → 回傳清單名稱與所有地點（名稱/地址/座標）。
// body: { url: string }
export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    await requireMember(req);
    const { url } = await req.json();
    if (typeof url !== 'string' || !url.trim() || url.length > 2000) {
      return NextResponse.json({ error: '連結格式錯誤' }, { status: 400 });
    }
    const result = await fetchGoogleMapsList(url.trim());
    return NextResponse.json(result);
  } catch (e) {
    return authErrorResponse(e);
  }
}
