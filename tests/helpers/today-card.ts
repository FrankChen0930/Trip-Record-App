import { expect, type Locator } from '@playwright/test';

/** Measure the rendered characters, so this fails even if only the last zone character wraps. */
export async function expectUnbrokenTransportTimes(container: Locator, times: string[]) {
  for (const time of times) {
    await expect(container).toContainText(time);
    const rects = await container.evaluate((element, text) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      const content = nodes.map(node => node.textContent).join('');
      const start = content.indexOf(text);
      if (start < 0) throw new Error(`Missing time: ${text}`);
      let offset = 0;
      const result: { top: number; bottom: number }[] = [];
      for (const node of nodes) {
        for (let i = 0; i < node.length; i++) {
          if (offset + i < start || offset + i >= start + text.length || /\s/.test(node.data[i])) continue;
          const range = document.createRange();
          range.setStart(node, i); range.setEnd(node, i + 1);
          const rect = range.getBoundingClientRect();
          result.push({ top: rect.top, bottom: rect.bottom });
        }
        offset += node.length;
      }
      return result;
    }, time);
    expect(rects.length).toBeGreaterThan(0);
    expect(Math.max(...rects.map(rect => rect.top)) - Math.min(...rects.map(rect => rect.top))).toBeLessThan(1);
  }
}
