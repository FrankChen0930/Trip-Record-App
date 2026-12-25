'use client';

import { useMutation, type UseMutationOptions, type UseMutationResult, type MutateOptions } from '@tanstack/react-query';
import { captureSessionOperation, isSessionChangedError, type SessionOperation } from './sessionBoundary';

type Action<T> = { value: T; operation: SessionOperation };

// Deferred callers must use scheduleSessionTask to capture identity before queueing.
// The envelope belongs to a single mutate call, including any async onMutate.
// Stale callbacks cannot restore optimistic snapshots or show errors in the next session.
export function useSessionMutation<TData = unknown, TError = Error, TVariables = void, TContext = unknown>(
  options: UseMutationOptions<TData, TError, TVariables, TContext>,
): UseMutationResult<TData, TError, TVariables, TContext> {
  const live = (action: Action<TVariables>, error?: unknown) => {
    if (isSessionChangedError(error)) return false;
    try { action.operation.assert(); return true; } catch { return false; }
  };
  const mutation = useMutation<TData, TError, Action<TVariables>, TContext>({
    ...options,
    retry: false,
    mutationFn: (action, context) => action.operation.run(() => options.mutationFn!(action.value, context)),
    onMutate: (action, context) => action.operation.run(() => options.onMutate?.(action.value, context) as TContext),
    onSuccess: (data, action, result, context) => {
      if (live(action)) return options.onSuccess?.(data, action.value, result, context);
    },
    onError: (error, action, result, context) => {
      if (live(action, error)) return options.onError?.(error, action.value, result, context);
    },
    onSettled: (data, error, action, result, context) => {
      if (live(action, error)) return options.onSettled?.(data, error, action.value, result, context);
    },
  });
  const callbacks = (local?: MutateOptions<TData, TError, TVariables, TContext>): MutateOptions<TData, TError, Action<TVariables>, TContext> => ({
    onSuccess: (data, action, result, context) => {
      if (live(action)) local?.onSuccess?.(data, action.value, result, context);
    },
    onError: (error, action, result, context) => {
      if (live(action, error)) local?.onError?.(error, action.value, result, context);
    },
    onSettled: (data, error, action, result, context) => {
      if (live(action, error)) local?.onSettled?.(data, error, action.value, result, context);
    },
  });
  return {
    ...mutation,
    variables: mutation.variables?.value,
    mutate: (value, local) => mutation.mutate({ value, operation: captureSessionOperation() }, callbacks(local)),
    mutateAsync: (value, local) => mutation.mutateAsync({ value, operation: captureSessionOperation() }, callbacks(local)),
  } as UseMutationResult<TData, TError, TVariables, TContext>;
}
