import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReceiptUnselected } from './receipt.ts';
import type { PreviewItem } from '../../lib/import/service.ts';

const row = (classification: PreviewItem['classification'], reasons: string[]): PreviewItem => ({
  item: { client_ref: 'synthetic', kind: 'candidate', payload: { name_zh: '合成候選' }, sources: [], depends_on: [] },
  classification, reasons, before: {}, after: {}, warnings: [],
});

test('receipt recognizes persisted unselected rows without the in-memory preview or selection', () => {
  for (const classification of ['NEW', 'FILL_BLANKS', 'REQUIRES_CONFIRMATION'] as const) {
    for (const reasons of [[], ['preview_confirmation_required']]) {
      assert.equal(isReceiptUnselected(JSON.parse(JSON.stringify(row(classification, reasons)))), true);
    }
  }
});

test('receipt keeps conflicts, skips, rejection and dependency blockers distinct from unselected rows', () => {
  for (const classification of ['CONFLICT', 'DUPLICATE', 'REJECTED'] as const) {
    assert.equal(isReceiptUnselected(row(classification, ['preview_confirmation_required'])), false);
  }
  for (const reason of ['atomic_dependency_blocked', 'existing_value:name_zh', 'ambiguous_identity']) {
    assert.equal(isReceiptUnselected(row('REQUIRES_CONFIRMATION', ['preview_confirmation_required', reason])), false);
  }
});
