/** Picks bundled artwork from text already on screen. Never fetches anything. */
export type SceneKey = 'seoul' | 'busan' | 'tokyo' | 'taipei' | 'coast';
export type PlaceKey = 'palace' | 'food' | 'cafe' | 'shop' | 'stay' | 'fun' | 'night' | 'train' | 'sea' | 'park' | 'flight' | 'ticket' | 'care' | 'place';

const scenes: [SceneKey, RegExp][] = [
  ['busan', /釜山|海雲台|廣安|busan/i],
  ['seoul', /首爾|韓國|仁川|seoul|korea/i],
  ['tokyo', /東京|日本|大阪|京都|沖繩|北海道|tokyo|osaka|kyoto|japan/i],
  ['taipei', /台北|臺北|台灣|臺灣|台中|臺中|高雄|台南|臺南|taipei|taiwan/i],
];
/** Earlier texts win, so pass the selected destination before the trip name. */
export function sceneFor(...texts: (string | null | undefined)[]): SceneKey {
  for (const text of texts) {
    const hit = text && scenes.find(([, pattern]) => pattern.test(text));
    if (hit) return hit[0];
  }
  return 'coast';
}

const byCategory: Record<string, PlaceKey> = {
  restaurant: 'food', cafe: 'cafe', shopping: 'shop', accommodation: 'stay', lodging: 'stay', entertainment: 'fun', experience: 'fun',
  nightlife: 'night', transport: 'train', rental: 'train', flight: 'flight', ticket: 'ticket', medical: 'care', insurance: 'care',
};
const byName: [PlaceKey, RegExp][] = [
  ['cafe', /咖啡|甜點|茶館|cafe|coffee/i],
  ['food', /食|餐|市場|夜市|小吃|烤肉|麵|restaurant|market/i],
  ['stay', /宿|飯店|酒店|旅店|營地|hotel/i],
  ['flight', /機場|航班|登機|airport/i],
  ['train', /車站|高鐵|火車|地鐵|快線|station/i],
  ['sea', /海|灘|沙灘|港|島|beach/i],
  ['park', /公園|山|森林|步道|湖|瀑布|塔|park/i],
  ['shop', /購物|百貨|商店|老街|shop|mall/i],
  ['palace', /宮|寺|廟|古蹟|城|博物館|palace|temple|museum/i],
];
/** A specific category decides; sights and unknown ones are refined by name. */
export function placeFor(category?: string | null, name?: string | null): PlaceKey {
  if (category && Object.hasOwn(byCategory, category)) return byCategory[category];
  return byName.find(([, pattern]) => name && pattern.test(name))?.[0]
    ?? (category === 'spot' || category === 'attraction' ? 'palace' : 'place');
}

/** Stable colour slot for a person, so the same companion looks the same on every page. */
export function avatarTone(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % 6;
}
/** First letter of a name, skipping surrogate halves; Latin names with two parts give two letters. */
export function initial(name: string): string {
  const text = name.trim(), parts = text.match(/[A-Z][a-z]+|[a-z]+/g) ?? [];
  if (/^[A-Za-z][A-Za-z ._-]*$/.test(text) && parts.length > 1) return (parts[0]!.charAt(0) + parts[1]!.charAt(0)).toUpperCase();
  return [...text][0]?.toUpperCase() ?? '?';
}
