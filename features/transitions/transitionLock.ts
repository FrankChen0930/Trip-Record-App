// 主題切換與頁面導航共用同一把鎖，避免瀏覽器略過尚未完成的快照。
let owner: symbol | undefined;

export function acquireTransition(): (() => void) | undefined {
  if (owner) return;
  const token = Symbol();
  owner = token;
  return () => { if (owner === token) owner = undefined; };
}
