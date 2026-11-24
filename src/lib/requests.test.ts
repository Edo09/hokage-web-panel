import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ContentRequest } from '@/types';
import {
  groupPendingByClient,
  pendingOf,
  requestDetail,
  requestFilter,
  requestWords,
  requestsSummary,
  showRequestChip,
} from '@/lib/requests';

const req = (over: Partial<ContentRequest> = {}): ContentRequest => ({
  id: 'r1',
  user_id: 'a',
  kind: 'program',
  status: 'pending',
  note: null,
  created_at: '2026-11-20T10:00:00Z',
  resolved_at: null,
  ...over,
});

describe('requestWords', () => {
  it('words a program request, and where to answer it', () => {
    assert.deepEqual(requestWords('program'), { title: 'Solicitó un programa', action: 'Crear programa', tab: 'programs' });
  });

  it('words a nutrition plan request, and where to answer it', () => {
    assert.deepEqual(requestWords('nutrition_plan'), {
      title: 'Solicitó un plan de nutrición',
      action: 'Crear plan',
      tab: 'nutrition',
    });
  });

  it('knows nothing else, not even names every object has', () => {
    for (const kind of ['', 'supplement_plan', 'Program', 'constructor', '__proto__', 'toString']) {
      assert.equal(requestWords(kind), null, kind || '(empty)');
    }
  });
});

describe('requestDetail', () => {
  it('is the note, trimmed', () => {
    assert.equal(requestDetail('  Quiero ganar masa muscular  '), 'Quiero ganar masa muscular');
  });

  it('says there is no note for none, an empty one or blanks', () => {
    for (const note of [null, undefined, '', '   ', '\n']) assert.equal(requestDetail(note), 'Sin nota');
  });
});

describe('pendingOf', () => {
  it('keeps the pending ones, oldest first, and leaves its input alone', () => {
    const input = [
      req({ id: 'late', created_at: '2026-11-22T10:00:00Z' }),
      req({ id: 'done', status: 'fulfilled', created_at: '2026-11-18T10:00:00Z' }),
      req({ id: 'early', created_at: '2026-11-19T10:00:00Z' }),
      req({ id: 'gone', status: 'dismissed', created_at: '2026-11-17T10:00:00Z' }),
    ];
    assert.deepEqual(pendingOf(input).map((r) => r.id), ['early', 'late']);
    assert.deepEqual(input.map((r) => r.id), ['late', 'done', 'early', 'gone']);
  });
});

describe('groupPendingByClient', () => {
  it('groups the pending requests by client, oldest first within each', () => {
    const map = groupPendingByClient([
      req({ id: 'a2', user_id: 'a', kind: 'nutrition_plan', created_at: '2026-11-21T10:00:00Z' }),
      req({ id: 'b1', user_id: 'b', created_at: '2026-11-20T10:00:00Z' }),
      req({ id: 'a1', user_id: 'a', created_at: '2026-11-19T10:00:00Z' }),
      req({ id: 'a0', user_id: 'a', status: 'fulfilled', created_at: '2026-11-10T10:00:00Z' }),
    ]);
    assert.deepEqual(map.get('a')?.map((r) => r.id), ['a1', 'a2']);
    assert.deepEqual(map.get('b')?.map((r) => r.id), ['b1']);
    assert.equal(map.size, 2);
  });

  it('is empty when nothing is pending', () => {
    assert.equal(groupPendingByClient([]).size, 0);
    assert.equal(groupPendingByClient([req({ status: 'dismissed' })]).size, 0);
  });
});

describe('requestFilter', () => {
  const clients = [
    { id: 'a', pendingRequests: [req()] },
    { id: 'b', pendingRequests: [] },
    { id: 'c', pendingRequests: [req({ user_id: 'c', kind: 'nutrition_plan' })] },
    { id: 'd', pendingRequests: [req({ user_id: 'd', status: 'fulfilled' })] },
  ];

  it('«all» keeps everyone, in order', () => {
    assert.deepEqual(requestFilter(clients, 'all').map((c) => c.id), ['a', 'b', 'c', 'd']);
  });

  it('«requests» keeps only the clients with a request still pending', () => {
    assert.deepEqual(requestFilter(clients, 'requests').map((c) => c.id), ['a', 'c']);
  });
});

describe('showRequestChip', () => {
  it('shows the chip while someone has asked, or while its filter is open', () => {
    assert.equal(showRequestChip(0, 'all'), false, 'nothing to filter: the list looks as it always did');
    assert.equal(showRequestChip(2, 'all'), true);
    assert.equal(showRequestChip(0, 'requests'), true, 'the last one was answered: the way back stays');
    assert.equal(showRequestChip(2, 'requests'), true);
  });
});

describe('requestsSummary', () => {
  it('says what was asked for, once per kind', () => {
    assert.equal(requestsSummary([req()]), 'Solicitó un programa');
    assert.equal(requestsSummary([req({ kind: 'nutrition_plan' })]), 'Solicitó un plan de nutrición');
    assert.equal(
      requestsSummary([req({ kind: 'nutrition_plan', id: 'r2' }), req(), req({ id: 'r3' })]),
      'Solicitó un programa y un plan de nutrición',
    );
  });

  it('says nothing when nothing is pending', () => {
    assert.equal(requestsSummary([]), '');
    assert.equal(requestsSummary([req({ status: 'dismissed' })]), '');
  });
});
