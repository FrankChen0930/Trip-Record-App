import { requireMember, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { placesFetch } from '@/lib/places';

// 地點文字搜尋代理（Places Text Search）。
// body: { query: string, lat?: number, lng?: number }
// 有座標時以其為中心做 locationBias，讓「在台南搜咖啡」優先回台南的結果。
export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    await requireMember(req);
    const { query, lat, lng, language } = await req.json();
    if (language !== undefined && (typeof language !== 'string' || language.length > 35 || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language))) return NextResponse.json({error:'語言格式錯誤'},{status:400});
    if (typeof query !== 'string' || !query.trim() || query.length > 100) {
      return NextResponse.json({ error: 'query 格式錯誤' }, { status: 400 });
    }

    if ((lat !== undefined || lng !== undefined) &&
        (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
         typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180)) {
      return NextResponse.json({ error: 'lat/lng 格式錯誤' }, { status: 400 });
    }

    const body: Record<string, unknown> = {
      ...(language ? {languageCode:language} : {}),
      textQuery: query.trim(),
      maxResultCount: 8,
    };
    if (typeof lat === 'number' && typeof lng === 'number') {
      body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 30000 } };
    }

    const places = await placesFetch('places:searchText', body);
    return NextResponse.json({ places });
  } catch (e) {
    return authErrorResponse(e);
  }
}
