import { RECYCLE_BIN } from '@/lib/featureFlags';
import {useRef} from 'react';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { requireMutationRows } from '@/lib/mutationResult';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { expensesApi, type ExpenseInput } from '../api';

function useInvalidateExpenses(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return () => RECYCLE_BIN ? queryClient.invalidateQueries() : queryClient.invalidateQueries({ queryKey: ['expenses', tripId] });
}

// 新增或編輯支出（有 id 走 update，無 id 走 insert）
export function useSaveExpense(tripId: string | undefined) {
  const invalidate = useInvalidateExpenses(tripId);
  return useMutation({
    mutationFn: async (vars: { id: string | null; payload: ExpenseInput }) => {
      const operation = captureSessionOperation();
      const result = vars.id
        ? await operation.run(() => expensesApi.update(vars.id!, vars.payload))
        : await operation.run(() => expensesApi.create(vars.payload));
      requireMutationRows(result);
    },
    onSuccess: () => invalidate(),
  });
}

export function useDeleteExpense(tripId: string | undefined) {
  const invalidate = useInvalidateExpenses(tripId);
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => expensesApi.remove(id));
      requireMutationRows(result);
    },
    onSuccess: () => invalidate(),
  });
}

export function useSettleDebt(tripId: string | undefined) {
  const pending=useRef<{signature:string;key:string}|null>(null);
  const invalidate = useInvalidateExpenses(tripId);
  return useMutation({
    mutationFn: async (vars: { debtor: string; creditor: string; amount: number; currency?: ExpenseInput['currency'] }) => {
      const operation = captureSessionOperation();
      const signature=JSON.stringify([tripId,vars]);
      if(pending.current?.signature!==signature)pending.current={signature,key:crypto.randomUUID()};
      const result = await operation.run(() => expensesApi.insertTransfer(tripId, vars.debtor, vars.creditor, vars.amount, vars.currency,pending.current!.key));
      requireMutationRows(result);
    },
    onSuccess: async () => { await invalidate(); pending.current=null; },
  });
}
