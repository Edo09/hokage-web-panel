import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CoachNotification } from '@/types';
import { describeNotice } from '@/lib/notices';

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
