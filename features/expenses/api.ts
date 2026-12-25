import { RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { membershipEnabled } from '@/features/management/hooks';
import { supabase } from '@/lib/supabase/client';
import type { Expense } from '@/lib/types';
import { MULTI_CURRENCY } from '@/lib/featureFlags';
import {fromDecimal} from '@/lib/domain/money';
import { expensePayload, legacyColumns, currencyColumns } from './payload';
import type { ExpenseInput } from './payload';
export type { ExpenseInput } from './payload';
export const expensesApi = {
  list: (tripId: string) =>
    supabase.from('trip_expenses').select((MULTI_CURRENCY ? currencyColumns : legacyColumns)+(membershipEnabled?',created_by':'')).eq('trip_id', tripId).order('created_at', { ascending: false }).returns<Expense[]>(),
  create: (payload: ExpenseInput) =>
    supabase.from('trip_expenses').insert([expensePayload(payload, MULTI_CURRENCY)]).select('id'),
  update: (id: string, payload: ExpenseInput) =>
    supabase.from('trip_expenses').update(expensePayload(payload, MULTI_CURRENCY)).eq('id', id).select('id'),
  remove: (id: string) =>
    RECYCLE_BIN ? recycleRemove('expense',id) : supabase.from('trip_expenses').delete().eq('id', id).select('id'),
  insertTransfer: (tripId: string | undefined, debtor: string, creditor: string, amount: number, currency: ExpenseInput['currency'] = 'TWD', settlementKey=crypto.randomUUID()) =>
    membershipEnabled ? supabase.rpc('app_settle_transfer',{p_key:settlementKey,p_trip:tripId,p_to:creditor,p_amount:fromDecimal(String(amount),currency??'TWD').amountMinor,p_currency:currency}).then(r=>({...r,data:r.data?[{id:r.data}]:null})) : supabase.from('trip_expenses').insert([expensePayload({
      item_name: '✔️ 結清款項', amount, payer: debtor, participants: [creditor], split_type: 'equal', split_details: null, is_transfer: true, trip_id: tripId, currency,
    }, MULTI_CURRENCY)]).select('id'),
};
