import type { PreviewItem } from '../../lib/import/service.ts';

// Receipts persist preview classifications, including the confirmation reason.
// Only rows with no blocker beyond confirmation can be described as unselected.
export function isReceiptUnselected(row: PreviewItem): boolean {
  return ['NEW', 'FILL_BLANKS', 'REQUIRES_CONFIRMATION'].includes(row.classification)
    && row.reasons.every(reason => reason === 'preview_confirmation_required');
}
