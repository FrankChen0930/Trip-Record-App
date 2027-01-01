/** Curated airport labels. Time zones are never a source of airport geography. */
const cities: Readonly<Record<string, string>> = {
  TPE: '台北／桃園', TSA: '台北／松山', KHH: '高雄', RMQ: '台中', TNN: '台南', HUN: '花蓮', TTT: '台東', MZG: '澎湖', KNH: '金門',
  ICN: '首爾／仁川', GMP: '首爾／金浦', CJU: '濟州', PUS: '釜山', TAE: '大邱', CJJ: '清州',
  NRT: '東京／成田', HND: '東京／羽田', KIX: '大阪／關西', ITM: '大阪／伊丹', FUK: '福岡', CTS: '札幌／新千歲', OKA: '沖繩／那霸', NGO: '名古屋',
  KOJ: '鹿兒島', KMJ: '熊本', OIT: '大分', NGS: '長崎', SDJ: '仙台', HIJ: '廣島', TAK: '高松', MYJ: '松山', HKD: '函館', AKJ: '旭川', KMQ: '小松',
  HKG: '香港', MFM: '澳門', PEK: '北京／首都', PKX: '北京／大興', PVG: '上海／浦東', SHA: '上海／虹橋', CAN: '廣州', SZX: '深圳', XMN: '廈門',
  CTU: '成都／雙流', TFU: '成都／天府', CKG: '重慶', HGH: '杭州', NKG: '南京', XIY: '西安', TAO: '青島', WUH: '武漢', KMG: '昆明',
  BKK: '曼谷', DMK: '曼谷／廊曼', CNX: '清邁', HKT: '普吉島', SIN: '新加坡', KUL: '吉隆坡', PEN: '檳城', BKI: '亞庇',
  SGN: '胡志明市', HAN: '河內', DAD: '峴港', PQC: '富國島', MNL: '馬尼拉', CEB: '宿霧', DPS: '峇里島', CGK: '雅加達', PNH: '金邊',
  LHR: '倫敦／希斯洛', CDG: '巴黎／戴高樂', FRA: '法蘭克福', AMS: '阿姆斯特丹', FCO: '羅馬', DXB: '杜拜', DOH: '杜哈',
  LAX: '洛杉磯', SFO: '舊金山', JFK: '紐約／甘迺迪', EWR: '紐約／紐華克', SEA: '西雅圖', ORD: '芝加哥', HNL: '檀香山', YVR: '溫哥華',
  SYD: '雪梨', MEL: '墨爾本', BNE: '布里斯本', PER: '伯斯', AKL: '奧克蘭',
};

export function normalizeAirportCode(code?: string | null): string {
  const normalized = code?.trim().toUpperCase() ?? '';
  return /^[A-Z]{3}$/.test(normalized) ? normalized : '';
}

/** Unknown, malformed and missing codes deliberately have no city label. */
export function airportCity(code?: string | null): string {
  const normalized = normalizeAirportCode(code);
  return Object.hasOwn(cities, normalized) ? cities[normalized] : '';
}
