import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bestEffort } from '@/lib/bestEffort';

describe('bestEffort', () => {
  it('is the value when the work succeeds', async () => {
    assert.equal(await bestEffort(async () => 42), 42);
    assert.equal(await bestEffort(() => 'sync'), 'sync');
  });

  it('is null when the work rejects, never a throw', async () => {
    assert.equal(
      await bestEffort(async () => {
        throw new Error('network');
      }),
      null,
    );
  });

  it('is null when the work throws before it returns a promise', async () => {
    assert.equal(
      await bestEffort(() => {
        throw new Error('thrown at once');
      }),
      null,
    );
  });

  it('keeps a null the work itself returns', async () => {
    assert.equal(await bestEffort(async () => null), null);
  });
});
