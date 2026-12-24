import { requireMember, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { placeOpeningHours } from '@/lib/places';

// 行程卡營業時間代理：回傳地點的每週營業時間文字（zh-TW）。
// body: { placeId: string }；查無資訊時 weekdayDescriptions 為 null。
export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    await requireMember(req);
    const { placeId } = await req.json();
    if (typeof placeId !== 'string' || !placeId.trim() || placeId.length > 300) {
      return NextResponse.json({ error: 'placeId 格式錯誤' }, { status: 400 });
    }
    const weekdayDescriptions = await placeOpeningHours(placeId.trim());
    return NextResponse.json({ weekdayDescriptions });
  } catch (e) {
    return authErrorResponse(e);
  }
}
