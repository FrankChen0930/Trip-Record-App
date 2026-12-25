import { requireMember, authErrorResponse } from '@/lib/serverAuth';
import { checkOrigin } from '@/lib/apiGuard';
import { NextRequest, NextResponse } from 'next/server';
import { placesFetch } from '@/lib/places';

// 建議景點代理（Places Nearby Search）。
// body: { lat: number, lng: number, kind?: 'attraction' | 'food' | 'cafe' }
const KIND_TYPES: Record<string, string[]> = {
  attraction: ['tourist_attraction'],
  food: ['restaurant'],
  cafe: ['cafe', 'bakery'],
};

export async function POST(req: NextRequest) {
  const denied = checkOrigin(req);
  if (denied) return denied;
  try {
    await requireMember(req);
    const { lat, lng, kind, language } = await req.json();
    if (language !== undefined && (typeof language !== 'string' || language.length > 35 || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language))) return NextResponse.json({error:'語言格式錯誤'},{status:400});
    if (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
        typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180) {
      return NextResponse.json({ error: 'lat/lng 格式錯誤' }, { status: 400 });
    }
    const includedTypes = Object.hasOwn(KIND_TYPES, String(kind ?? 'attraction')) ? KIND_TYPES[String(kind ?? 'attraction')] : undefined;
    if (!includedTypes) {
      return NextResponse.json({ error: `不支援的類型：${kind}` }, { status: 400 });
    }

    const places = await placesFetch('places:searchNearby', {
      ...(language ? {languageCode:language} : {}),
      includedTypes,
      maxResultCount: 12,
      rankPreference: 'POPULARITY',
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lng }, radius: 3000 },
      },
    });
    return NextResponse.json({ places });
  } catch (e) {
    return authErrorResponse(e);
  }
}
