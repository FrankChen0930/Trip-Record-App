export function aspectRatio(width: number, height: number): number {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? width / height : 4 / 3;
}

// 高度使用欄寬為單位；相同估高時固定優先左欄。
export function assignColumns(ratios: readonly (number | undefined)[], count: number): number[] {
  if (!Number.isInteger(count) || count < 1) throw new RangeError('欄數必須為正整數');
  const heights = Array<number>(count).fill(0);
  return ratios.map((ratio) => {
    const column = heights.indexOf(Math.min(...heights));
    const validRatio = ratio !== undefined && Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3;
    heights[column] += 1 / validRatio;
    return column;
  });
}
