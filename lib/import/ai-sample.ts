/** Hand-authored synthetic fixture, never a claim about real Seoul venues. */
const names = ['合成漢江散步', '合成首爾咖啡', '合成市場小吃', '合成韓屋展館', '合成書店', '合成公園', '合成夜景', '合成茶屋', '合成市場小吃', '合成來源分歧館'];
export const aiSample = { candidates: names.map((name, index) => ({
  name, name_local: `합성 장소 ${index === 8 ? 3 : index + 1}`, city: '首爾',
  category: index === 1 ? 'cafe' : index === 2 || index === 8 ? 'restaurant' : 'attraction',
  reason: index === 8 ? '合成推薦 3' : `合成推薦 ${index + 1}`, status: 'unconfirmed',
  cost: index === 0 ? {amount_minor:'0',currency:'KRW',unit:'person'} : index === 2 || index === 8 ? {amount_minor:'12000',currency:'KRW',unit:'person'} : null,
  sources: index === 9 ? [{title:'合成來源甲',claim:'週一開放',date:'2026-12-20'}, {title:'合成來源乙',claim:'週一不開放',date:'2026-12-21'}] : [],
})) };
