export type SheetCell = string | number | boolean | Date | null | undefined;

export interface ParsedRow {
day: number;
start_time: string;
end_time: string;
location: string;
transport_type: string;
item_type: string;
note: string;
map_url: string;
}

// ===== 輔助工具 =====

const parseTime = (val: SheetCell): string => {
  if (!val && val !== 0) return '';
  const s = String(val).trim();
  if (!s) return '';

  // Excel 時間序列值 (0 < x < 1)
  if (!isNaN(Number(s)) && Number(s) > 0 && Number(s) < 1) {
    const totalMinutes = Math.round(Number(s) * 24 * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // HH:MM 格式
  const timeMatch = s.match(/(\d{1,2}):(\d{2})/);
  if (timeMatch) {
    return `${String(timeMatch[1]).padStart(2, '0')}:${timeMatch[2]}`;
  }

  // 純數字 4 位 (如 0836 → 08:36, 1530 → 15:30)
  const fourDigit = s.match(/^(\d{3,4})$/);
  if (fourDigit) {
    const num = fourDigit[1].padStart(4, '0');
    return `${num.substring(0, 2)}:${num.substring(2, 4)}`;
  }

  return '';
};

const parseTransport = (val: SheetCell): string => {
  if (!val) return '交通未定';
  const s = String(val).trim().toLowerCase();
  if (/高鐵|hsr|thsr/.test(s)) return '高鐵';
  if (/火車|台鐵|train|區間|自強|莒光/.test(s)) return '火車';
  if (/汽車|開車|car|自駕/.test(s)) return '汽車';
  if (/步行|走路|walk|徒步|散步/.test(s)) return '步行';
  if (/機車|motorcycle|scooter/.test(s)) return '機車';
  if (/地鐵|捷運|metro|subway/.test(s)) return '捷運／地鐵';
  if (/公車|bus/.test(s)) return '公車';
  return '交通未定';
};

const isTimeValue = (val: SheetCell): boolean => {
  if (!val) return false;
  const s = String(val).trim();
  return /^\d{1,2}:\d{2}/.test(s) || (/^\d{3,4}$/.test(s) && parseInt(s) <= 2400) ||
         (!isNaN(Number(s)) && Number(s) > 0 && Number(s) < 1);
};

const isDayHeader = (val: SheetCell): number | null => {
  if (!val) return null;
  const s = String(val).trim();
  // 匹配: "第一天", "第二天", "Day 1", "D1", "第1天", "第一天 7/19 (五)" 等
  const patterns = [
    /第([一二三四五六七八九十\d]+)天/,
    /day\s*(\d+)/i,
    /^D(\d+)$/i,
  ];
  const numMap: Record<string, number> = {
    '一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
    '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
  };
  for (const p of patterns) {
    const m = s.match(p);
    if (m) {
      const raw = m[1];
      if (numMap[raw]) return numMap[raw];
      const n = parseInt(raw);
      if (!isNaN(n) && n > 0 && n <= 100) return n;
    }
  }
  return null;
};

const isEmptyRow = (row: SheetCell[]): boolean => {
  return !row || row.every((c: SheetCell) => !c || String(c).trim() === '');
};

const isLocationLike = (val: SheetCell): boolean => {
  if (!val) return false;
  const s = String(val).trim();
  if (!s || s.length < 2) return false;
  // 排除純數字、純時間、太長的欄位名
  if (/^\d+$/.test(s)) return false;
  if (isTimeValue(s)) return false;
  return true;
};

// ===== 橫向格式解析（你的主要格式）=====
// 行1: 第一天 7/19 (五) | | | 第二天 7/20 (六) | ...
// 行2: 時間 | 行程 | 備註 | 時間 | 行程 | 備註 | ...
// 行3+: 資料

export const parseHorizontal = (rawData: SheetCell[][]): ParsedRow[] => {
  const row0 = rawData[0] as SheetCell[] || [];
  const row1 = rawData[1] as SheetCell[] || [];
  const rows: ParsedRow[] = [];

  // 找出每天的欄位起始位置和天數
  const dayGroups: { day: number; startCol: number }[] = [];
  for (let c = 0; c < row0.length; c++) {
    const dayNum = isDayHeader(row0[c]);
    if (dayNum !== null) {
      dayGroups.push({ day: dayNum, startCol: c });
    }
  }

  if (dayGroups.length === 0) return [];

  // 判斷每天佔幾欄
  const colsPerDay = dayGroups.length > 1 ? dayGroups[1].startCol - dayGroups[0].startCol : 3;

  // 在每個 day group 內辨識子欄位（時間、行程、備註）
  for (const dg of dayGroups) {
    // 分析 row1 (子標題行) 來辨識哪欄是什麼
    let timeCol = -1, locCol = -1, noteCol = -1;

    for (let c = dg.startCol; c < dg.startCol + colsPerDay && c < row1.length; c++) {
      const header = String(row1[c] || '').trim().toLowerCase();
      if (/時間|time/.test(header)) timeCol = c;
      else if (/行程|地點|景點|location|place|目的/.test(header)) locCol = c;
      else if (/備註|note|memo|說明/.test(header)) noteCol = c;
    }

    // 如果沒找到，用位置猜測 (時間、行程、備註)
    if (timeCol === -1 && locCol === -1) {
      timeCol = dg.startCol;
      locCol = dg.startCol + 1;
      noteCol = colsPerDay >= 3 ? dg.startCol + 2 : -1;
    } else if (locCol === -1) {
      // 有時間欄但沒行程欄，行程在時間右邊
      locCol = timeCol + 1;
    }

    // 從第三行開始讀資料
    for (let r = 2; r < rawData.length; r++) {
      const row = rawData[r] as SheetCell[];
      if (!row) continue;

      const location = locCol >= 0 ? String(row[locCol] || '').trim() : '';
      const timeVal = timeCol >= 0 ? row[timeCol] : '';
      const noteVal = noteCol >= 0 ? String(row[noteCol] || '').trim() : '';

      // 跳過空行或非行程內容（如「攜帶清單」等段落標題）
      if (!location || !isLocationLike(location)) continue;

      // 檢查是否為段落分隔（如「攜帶清單」）
      const firstCell = String(row[0] || '').trim();
      if (/清單|準備|事項|ToDo|checklist/i.test(firstCell)) break;

      rows.push({
        day: dg.day,
        start_time: parseTime(timeVal),
        end_time: '',
        location,
        transport_type: parseTransport(noteVal),
        item_type: 'activity',
        note: noteVal,
        map_url: '',
      });
    }
  }

  return rows;
};

// ===== 縱向格式解析（備用）=====
export const parseVertical = (rawData: SheetCell[][]): ParsedRow[] => {
  const headers = (rawData[0] as SheetCell[]).map((h: SheetCell) => String(h).trim());
  const rows: ParsedRow[] = [];

  const identifyCol = (h: string): string | null => {
    const lc = h.toLowerCase().replace(/\s/g, '');
    if (/day|天|日期/.test(lc)) return 'day';
    if (/^(start|開始|出發|時間)/.test(lc) || /starttime/.test(lc)) return 'start_time';
    if (/^(end|結束|抵達)/.test(lc) || /endtime/.test(lc)) return 'end_time';
    if (/地[點址]|location|place|景點|行程|目的/.test(lc)) return 'location';
    if (/交通|transport|移動|方式/.test(lc)) return 'transport_type';
    if (/備註|note|memo|說明/.test(lc)) return 'note';
    if (/map|地圖|連結|link|url|google/.test(lc)) return 'map_url';
    return null;
  };

  const colMap: Record<string, number> = {};
  headers.forEach((h, i) => {
    const field = identifyCol(h);
    if (field && !(field in colMap)) colMap[field] = i;
  });

  if (!('location' in colMap)) {
    headers.forEach((h, i) => {
      if (!Object.values(colMap).includes(i) && !('location' in colMap) && h.length > 0) {
        colMap['location'] = i;
      }
    });
  }

  let currentDay = 1;
  for (let i = 1; i < rawData.length; i++) {
    const row = rawData[i] as SheetCell[];
    if (isEmptyRow(row)) continue;

    const location = colMap['location'] !== undefined ? String(row[colMap['location']] || '').trim() : '';
    if (!location) continue;

    if (colMap['day'] !== undefined) {
      const dayVal = isDayHeader(row[colMap['day']]);
      if (dayVal) currentDay = dayVal;
      else {
        const n = parseInt(String(row[colMap['day']]).replace(/[^\d]/g, ''));
        if (!isNaN(n) && n > 0 && n <= 100) currentDay = n;
      }
    }

    rows.push({
      day: currentDay,
      start_time: colMap['start_time'] !== undefined ? parseTime(row[colMap['start_time']]) : '',
      end_time: colMap['end_time'] !== undefined ? parseTime(row[colMap['end_time']]) : '',
      location,
      transport_type: parseTransport(colMap['transport_type'] !== undefined ? row[colMap['transport_type']] : ''),
      item_type: 'activity',
      note: colMap['note'] !== undefined ? String(row[colMap['note']] || '').trim() : '',
      map_url: colMap['map_url'] !== undefined ? String(row[colMap['map_url']] || '').trim() : '',
    });
  }
  return rows;
};

// ===== 自動偵測格式 =====
export const detectFormat = (rawData: SheetCell[][]): 'horizontal' | 'vertical' => {
  const row0 = rawData[0] as SheetCell[] || [];
  // 橫向：第一行有多個「第X天」
  let dayHeaders = 0;
  for (const cell of row0) {
    if (isDayHeader(cell) !== null) dayHeaders++;
  }
  if (dayHeaders >= 2) return 'horizontal';

  // 橫向：第二行有重複的「時間」「行程」模式
  const row1 = rawData[1] as SheetCell[] || [];
  let timeHeaders = 0;
  for (const cell of row1) {
    if (/時間|time/i.test(String(cell || ''))) timeHeaders++;
  }
  if (timeHeaders >= 2) return 'horizontal';

  return 'vertical';
};


