type MutationResult = { data: unknown; error: unknown };
export function requireMutationRows({ data, error }: MutationResult, identityColumn = 'id'): void {
  if (error) {
    if (typeof error === 'object' && error !== null && 'message' in error)
      throw new Error(String(error.message));
    throw error;
  }
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  if (!rows.length || !rows.every(row => row && typeof row === 'object' && identityColumn in row && typeof row[identityColumn] === 'string' && row[identityColumn].length > 0))
    throw new Error('操作未完成，可能已失去權限或資料已不存在。請重新整理後再試。');
}
