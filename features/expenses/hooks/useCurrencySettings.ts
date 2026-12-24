import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import { requireMutationRows } from '@/lib/mutationResult';
import type { BudgetRow, FxRate } from '../currency';
export function useCurrencySettings(tripId: string | undefined) {
  const client = useQueryClient();
  const rates = useQuery({ queryKey: ['fx-rates', tripId], enabled: MULTI_CURRENCY && !!tripId, queryFn: async (): Promise<FxRate[]> => {
    const { data, error } = await supabase.from('trip_fx_rates').select('trip_id,currency,rate_to_base::text,source,recorded_at,recorded_by,note').eq('trip_id', tripId!);
    if (error) throw error;
    return data ?? [];
  } });
  const budgets = useQuery({ queryKey: ['currency-budgets', tripId], enabled: MULTI_CURRENCY && !!tripId, queryFn: async (): Promise<BudgetRow[]> => {
    const { data, error } = await supabase.from('trip_category_budgets').select('trip_id,category,custom_label,scope,member_id,currency,amount_minor::text').eq('trip_id', tripId!);
    if (error) throw error;
    return data ?? [];
  } });
  const saveRate = useMutation({ mutationFn: async (row: FxRate) => {
    const operation = captureSessionOperation();
    requireMutationRows(await operation.run(() => supabase.from('trip_fx_rates').upsert(row, { onConflict: 'trip_id,currency' }).select('trip_id')), 'trip_id');
  }, onSuccess: () => client.invalidateQueries({ queryKey: ['fx-rates', tripId] }) });
  const saveBudget = useMutation({ mutationFn: async (row: BudgetRow) => {
    const operation = captureSessionOperation();
    requireMutationRows(await operation.run(() => supabase.from('trip_category_budgets').upsert(row, { onConflict: 'trip_id,category,custom_label,scope,member_id,currency' }).select('trip_id')), 'trip_id');
  }, onSuccess: () => client.invalidateQueries({ queryKey: ['currency-budgets', tripId] }) });
  return { rates, budgets, saveRate, saveBudget };
}
