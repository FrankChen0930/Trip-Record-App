// 路由提交後仍等一個影格，逾時或取消則立即釋放瀏覽器快照。
export function waitForRouteCommit(
  scheduleFrame: (callback: () => void) => number,
  cancelFrame: (id: number) => void,
  timeoutMs = 1200,
) {
  let resolve: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  let frame: number | undefined;
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (frame !== undefined) cancelFrame(frame);
    resolve();
  };
  const timer = setTimeout(finish, timeoutMs);
  return {
    promise,
    commit: () => { if (!settled && frame === undefined) frame = scheduleFrame(finish); },
    cancel: finish,
  };
}
