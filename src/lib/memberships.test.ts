import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { giveAccessNow, openEndedAccess, renewedUntil, toDateOnly } from '@/lib/memberships';

const NOW = new Date('2026-11-24T16:00:00Z');
const DAY = 86_400_000;

describe('renewedUntil', () => {
  it('from an end still ahead it adds the days to that end', () => {
    const r = renewedUntil({ expires_at: '2026-12-10T12:00:00Z' }, NOW);
    assert.equal(r.getTime(), Date.parse('2027-01-09T12:00:00Z'));
  });

  it('from an end that has passed, or none, it adds the days to now', () => {
    assert.equal(renewedUntil({ expires_at: '2026-11-01T12:00:00Z' }, NOW).getTime(), NOW.getTime() + 30 * DAY);
    assert.equal(renewedUntil({ expires_at: null }, NOW).getTime(), NOW.getTime() + 30 * DAY);
    assert.equal(renewedUntil(null, NOW).getTime(), NOW.getTime() + 30 * DAY);
  });

  it('an end that is this very moment is not ahead', () => {
    assert.equal(renewedUntil({ expires_at: NOW.toISOString() }, NOW).getTime(), NOW.getTime() + 30 * DAY);
  });

  it('takes the number of days', () => {
    assert.equal(renewedUntil(null, NOW, 7).getTime(), NOW.getTime() + 7 * DAY);
  });
});

describe('toDateOnly', () => {
  it('is the local calendar date, zero-padded', () => {
    assert.equal(toDateOnly(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
    assert.equal(toDateOnly(new Date(2026, 10, 24, 0, 0)), '2026-11-24');
  });
});

describe('openEndedAccess', () => {
  it('is an active membership that starts today and never ends', () => {
    assert.deepEqual(openEndedAccess(new Date(2026, 10, 24, 23, 30)), {
      status: 'active',
      started_at: '2026-11-24',
      expires_at: null,
    });
  });
});

describe('giveAccessNow', () => {
  it('does nothing when it was not asked for', async () => {
    let calls = 0;
    assert.equal(await giveAccessNow(false, async () => void calls++), false);
    assert.equal(calls, 0);
  });

  it('writes once when asked, and says it worked', async () => {
    let calls = 0;
    assert.equal(await giveAccessNow(true, async () => void calls++), true);
    assert.equal(calls, 1);
  });

  it('a failed write is a «false», never a throw: the account exists and its one-time password must still be shown', async () => {
    assert.equal(
      await giveAccessNow(true, async () => {
        throw new Error('permission denied');
      }),
      false,
    );
    assert.equal(
      await giveAccessNow(true, () => {
        throw new Error('thrown before it returns a promise');
      }),
      false,
    );
  });
});
