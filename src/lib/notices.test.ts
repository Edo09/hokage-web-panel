import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CoachNotification } from '@/types';
import { describeNotice, noticeNeedsListRefresh } from '@/lib/notices';

const base = {
  id: 'n1',
  client_id: 'c1',
  read_at: null,
  created_at: '2026-11-24T12:00:00Z',
  client: { display_name: 'Ana', email: 'ana@example.com' },
};

describe('describeNotice', () => {
  it('day_completed: a success that opens the tracking tab', () => {
    const n: CoachNotification = {
      ...base,
      kind: 'day_completed',
      data: { program_id: 'p1', program_name: 'Fuerza', program_day_id: 'd1', day_label: 'Día A', week: 2, exercises: 5 },
    };
    assert.deepEqual(describeNotice(n), {
      tone: 'success',
      title: 'Completó un día de entreno',
      detail: 'Día A · semana 2 · Fuerza',
      href: '/clients/c1?tab=tracking',
    });
  });

  it('inactive: danger from seven days, warning before, and it opens the client page', () => {
    const inactive = (days: number): CoachNotification => ({
      ...base,
      kind: 'inactive',
      data: { days, last_trained: '2026-11-17', program_id: 'p1', program_name: 'Fuerza' },
    });
    assert.equal(describeNotice(inactive(7)).tone, 'danger');
    assert.equal(describeNotice(inactive(3)).tone, 'warning');
    assert.equal(describeNotice(inactive(7)).href, '/clients/c1');
    assert.equal(describeNotice(inactive(7)).title, '7 días sin entrenar');
    assert.equal(describeNotice(inactive(7)).detail, 'Último entreno el 17 nov · Fuerza');
  });

  it('inactive without a last session says since the block started', () => {
    const n: CoachNotification = {
      ...base,
      kind: 'inactive',
      data: { days: 5, last_trained: null, program_id: 'p1', program_name: 'Fuerza' },
    };
    assert.equal(describeNotice(n).detail, 'Sin entrenos desde que empezó Fuerza');
  });

  it('block_ending and block_ended open the programs tab', () => {
    const ending: CoachNotification = {
      ...base,
      kind: 'block_ending',
      data: { program_id: 'p1', program_name: 'Fuerza', duration_weeks: 4, end_date: '2026-11-30' },
    };
    const ended: CoachNotification = {
      ...base,
      kind: 'block_ended',
      data: { program_id: 'p1', program_name: 'Fuerza', end_date: '2026-11-20' },
    };
    assert.equal(describeNotice(ending).href, '/clients/c1?tab=programs');
    assert.equal(describeNotice(ending).detail, 'Fuerza · termina el 30 nov');
    assert.equal(describeNotice(ended).href, '/clients/c1?tab=programs');
    assert.equal(describeNotice(ended).tone, 'warning');
    assert.equal(describeNotice(ended).detail, 'Fuerza · acabó el 20 nov');
  });

  it('a kind this panel does not know yet still gets a row (stage 0: the bell never breaks)', () => {
    const n = { ...base, kind: 'future_kind', data: {} } as unknown as CoachNotification;
    assert.deepEqual(describeNotice(n), { tone: 'info', title: 'Novedad', detail: '', href: '/clients/c1' });
  });
});

describe('describeNotice: content_requested', () => {
  const requested = (kind: string, note: string | null): CoachNotification =>
    ({ ...base, kind: 'content_requested', data: { kind, request_id: 'r1', note } }) as unknown as CoachNotification;

  it('a program request opens the programs tab and carries the note', () => {
    assert.deepEqual(describeNotice(requested('program', 'Quiero ganar masa')), {
      tone: 'info',
      title: 'Solicitó un programa',
      detail: 'Quiero ganar masa',
      href: '/clients/c1?tab=programs',
    });
  });

  it('a nutrition plan request opens the nutrition tab', () => {
    assert.deepEqual(describeNotice(requested('nutrition_plan', null)), {
      tone: 'info',
      title: 'Solicitó un plan de nutrición',
      detail: 'Sin nota',
      href: '/clients/c1?tab=nutrition',
    });
  });

  it('a blank note says there is none', () => {
    assert.equal(describeNotice(requested('program', '   ')).detail, 'Sin nota');
  });

  it('a request kind this panel does not know, or a row with no data, is a plain «Novedad», never a throw', () => {
    const plain = { tone: 'info', title: 'Novedad', detail: '', href: '/clients/c1' };
    assert.deepEqual(describeNotice(requested('supplement_plan', null)), plain);
    const empty = { ...base, kind: 'content_requested', data: {} } as unknown as CoachNotification;
    assert.deepEqual(describeNotice(empty), plain);
    const none = { ...base, kind: 'content_requested', data: null } as unknown as CoachNotification;
    assert.deepEqual(describeNotice(none), plain);
  });
});

describe('noticeNeedsListRefresh', () => {
  const change = (eventType: string, kind: unknown) => ({ eventType, new: { id: 'n1', kind }, old: {} });

  it('a new request is news the lists show too (the Dashboard, the clients list)', () => {
    assert.equal(noticeNeedsListRefresh(change('INSERT', 'content_requested')), true);
  });

  it('a training day completed is too: it is the client’s last activity', () => {
    assert.equal(noticeNeedsListRefresh(change('INSERT', 'day_completed')), true);
  });

  it('any other new notice, and any change that is not an insert, is not', () => {
    for (const kind of ['inactive', 'block_ending', 'block_ended', 'future_kind']) {
      assert.equal(noticeNeedsListRefresh(change('INSERT', kind)), false, kind);
    }
    for (const kind of ['content_requested', 'day_completed']) {
      assert.equal(noticeNeedsListRefresh(change('UPDATE', kind)), false, `marking one read: ${kind}`);
      assert.equal(noticeNeedsListRefresh(change('DELETE', kind)), false, kind);
    }
  });

  it('a change it cannot read is not, and never throws', () => {
    for (const bad of [null, undefined, {}, 'INSERT', { eventType: 'INSERT' }, { eventType: 'INSERT', new: null }]) {
      assert.equal(noticeNeedsListRefresh(bad), false);
    }
  });
});
