export const THEME_STORAGE_KEY = 'app-theme';
export const APP_THEMES = [
  { id: 'sky', label: '晴空公路' },
  { id: 'postcard', label: '明信片牆' },
  { id: 'aurora', label: '夜行極光' },
] as const;
export type AppTheme = typeof APP_THEMES[number]['id'];

export function parseTheme(raw: unknown): AppTheme {
  return raw === 'postcard' || raw === 'aurora' ? raw : 'sky';
}

// 首次繪製前執行，白名單與 parseTheme 共用同一份來源。
export const THEME_INIT_SCRIPT = `(()=>{let t='sky';try{const v=localStorage.getItem('${THEME_STORAGE_KEY}');if(${JSON.stringify(APP_THEMES.map(t => t.id))}.includes(v))t=v}catch{}document.documentElement.dataset.appTheme=t})()`;
