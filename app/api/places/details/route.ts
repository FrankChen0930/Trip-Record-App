import { requireMember, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { placeBusinessStatus } from '@/lib/places';

// 探索清單存活檢查代理：回傳地點的 businessStatus。
// body: { placeId: string }
export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    await requireMember(req);
    const { placeId } = await req.json();
    if (typeof placeId !== 'string' || !placeId.trim() || placeId.length > 300) {
      return NextResponse.json({ error: 'placeId 格式錯誤' }, { status: 400 });
    }
    const businessStatus = await placeBusinessStatus(placeId.trim());
    return NextResponse.json({ businessStatus });
  } catch (e) {
    return authErrorResponse(e);
  }
}
