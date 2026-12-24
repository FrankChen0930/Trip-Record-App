export function rosterState(queries: { isLoading: boolean; error: unknown }[]) {
  const error = queries.find(query => query.error)?.error ?? null;
  return { isLoading: queries.some(query => query.isLoading), error, isError: !!error };
}
