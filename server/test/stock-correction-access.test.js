import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canDecideStockCorrection } from '../src/utils/stockCorrectionAccess.js';

describe('stock correction account access', () => {
  const owner = { _id: 'owner-1', role: 'owner' };
  it('allows the owner to decide regardless of who made the request', () => {
    assert.equal(canDecideStockCorrection(owner, { requestedBy: owner._id }), true);
    assert.equal(canDecideStockCorrection(owner, { requestedBy: 'inventory-1' }), true);
  });

  it('blocks administrators and other non-owner roles', () => {
    for (const role of ['sysadmin', 'manager', 'inventory', 'cashier']) {
      assert.equal(canDecideStockCorrection({ _id: 'user-1', role }), false);
    }
    assert.equal(canDecideStockCorrection(null), false);
  });
});
