import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openEndedAccess, renewedUntil, toDateOnly } from '@/lib/memberships';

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
