// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A paper chart read as a dated grid (data-model 4.36.0), checked day by day (plan 139 R3): hds-lib's real `conversationOf`
 * settles the fixtures, hds-feminine-cycle-ui's real chart draws them; the model and R9's pack check are faked.
 */
const ITEMS: Record<string, any> = {
  'body-vulva-mucus-inspect': { key: 'body-vulva-mucus-inspect', data: { type: 'convertible', label: { en: 'Cervical fluid' }, streamId: 'body-vulva-mucus-inspect' } },
  'body-vulva-bleeding': { key: 'body-vulva-bleeding', data: { type: 'number', label: { en: 'Bleeding' }, streamId: 'body-vulva-bleeding', eventType: 'ratio/proportion' } },
  'fertility-sexual-activity': { key: 'fertility-sexual-activity', data: { type: 'select', label: { en: 'Sexual activity' }, streamId: 'fertility-sexual-activity', eventType: 'reproductive-sexuality/detailed', options: [{ value: 'unspecified', label: { en: 'Intercourse, protection not stated' } }] } }
};

vi.mock('hds-lib', async (importOriginal) => {
  const real: any = await importOriginal();
  return {
    ...real,
    localizeText: (t: any) => (typeof t === 'string' ? t : (t?.en ?? '')),
    getHDSModel: () => ({ itemsDefs: { forKey: (k: string) => ITEMS[k] ?? null } }),
    eventToShortText: (e: any) => `${typeof e.content === 'object' ? e.content?.source?.sourceData?.mucus : e.content}`,
    cmcConversation: {
      ...real.cmcConversation,
      checkValueProposal: (p: any) => (p?.itemKey in ITEMS && typeof p.content === 'number' ? null : 'invalid-content')
    }
  };
});
vi.mock('../src/components/HDSFormField', () => ({
  HDSFormField: ({ value, onChange }: any) => <input aria-label='the value' value={String(value ?? '')} onChange={(e) => onChange(Number(e.target.value))} />
}));

const { cmcConversation } = await import('hds-lib');
const conv = await import('../src/conversation/index');
const cycleUi = await import('hds-feminine-cycle-ui');

const DOC = 'chartdoc0001';
const REC = 'conv-aaaaaaaaaaaa';
const SENT = 'conv-bbbbbbbbbbbb';
const EXTRACTION = { engine: 'hds-reader', engineVersion: '1', kbVersion: '1', backend: 'vision' };
const MUCUS = 'vulva-mucus-inspect/9d-vector';
let seq = 0;

function item (kind: 'question' | 'proposed-value' | 'answer', content: Record<string, any>, at = 100) {
  seq += 1;
  return { id: `ev${seq}`, streamId: kind === 'answer' ? SENT : REC, direction: kind === 'answer' ? 'sent' : 'received', kind, about: DOC, time: at, created: at, modified: at, content: { kind, about: DOC, ...content } } as any;
}
const anchor = (row: number, column: number, page = 1) => ({ attachmentId: 'att1', page, bbox: [column * 2, 90 - row * 5, 2, 4] });
/** Day n of a row that starts on 5 January 2026, at 12:00 UTC */
const timeOf = (day: number) => Date.parse('2026-01-05T12:00:00Z') / 1000 + (day - 1) * 86400;
const mucusContent = (code: string, frequency?: string) => ({ vectors: {}, source: { key: 'creighton', sourceData: { mucus: code }, ...(frequency ? { annotations: { frequency } } : {}) } });
function value (id: string, row: number, column: number, proposal: Record<string, any>, extra: Record<string, any> = {}, page = 1) {
  return item('proposed-value', {
    candidateId: id,
    grid: { row, column },
    anchor: anchor(row, column, page),
    printed: { label: String(column), value: extra.printedValue ?? 'x' },
    proposal: { clientData: { hdsTimePrecision: 'day' }, ...proposal },
    status: 'clear',
    extraction: EXTRACTION,
    ...extra
  });
}
const mucus = (id: string, row: number, column: number, code: string, opts: { frequency?: string; dated?: boolean; status?: string; page?: number } = {}) => value(id, row, column, {
  itemKey: 'body-vulva-mucus-inspect', type: MUCUS, content: mucusContent(code, opts.frequency), ...(opts.dated === false ? {} : { time: timeOf(column) })
}, { printedValue: code, ...(opts.status ? { status: opts.status } : {}) }, opts.page);
const bleeding = (id: string, row: number, column: number, flow: number) => value(id, row, column, { itemKey: 'body-vulva-bleeding', type: 'ratio/proportion', content: flow, time: timeOf(column) }, { printedValue: 'L' });
function notRead (id: string, row: number, column: number) {
  const v = value(id, row, column, {}, { status: 'unmapped', reason: 'not-read' });
  delete v.content.proposal;
  return v;
}
const rowQ = (row: number, page = 1) => item('question', { code: 'which-row-date', context: { grid: { row, column: 1 }, anchor: anchor(row, 1, page) } });
const answer = (target: any, action: string, extra: Record<string, any> = {}, at = 200) => item('answer', { inReplyTo: target.id, action, ...extra }, at);
const dayAnswer = (q: any, day: string) => answer(q, 'confirm', { time: Date.parse(day + 'T12:00:00Z') / 1000, timePrecision: 'day' });
const of = (items: any[]) => cmcConversation.conversationOf(items, DOC);

let root: Root | null = null;
let container: HTMLDivElement;
beforeEach(() => { seq = 0; vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 }))); });
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  vi.unstubAllGlobals();
});
async function render (ui: React.ReactElement) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(ui); });
}
const buttons = (within: ParentNode = container) => [...within.querySelectorAll('button')];
const button = (text: string, within: ParentNode = container) => buttons(within).find((b) => b.textContent?.trim() === text) ?? null;
async function click (el: Element | null) {
  expect(el, 'element to click').not.toBeNull();
  await act(async () => { (el as HTMLElement).click(); });
}
/** A day's button in the chart: row (from 0), day */
const dayButton = (row: number, day: number) => [...container.querySelectorAll('.hdsfc-cycle')[row].querySelectorAll('button.hdsfc-act')]
  .find((b) => new RegExp(`^Day ${day}[,:]`).test(b.querySelector('.hdsfc-sr')?.textContent ?? '')) ?? null;
const detail = () => container.querySelector('[data-chart-day]');

function actions () {
  return {
    confirm: vi.fn(async (..._a: any[]) => ({ ok: true as const })),
    correct: vi.fn(async (..._a: any[]) => ({ ok: true as const })),
    dismiss: vi.fn(async (..._a: any[]) => ({ ok: true as const })),
    answer: vi.fn(async (..._a: any[]) => ({ ok: true as const }))
  };
}

describe('[CHART] chartDraftOf: a dated grid as the rows of a chart draft', () => {
  it('not a dated grid: no rows', () => {
    const v = item('proposed-value', { candidateId: 'c1', proposal: { itemKey: 'body-vulva-bleeding', type: 'ratio/proportion', content: 0.35, time: 1 }, status: 'clear', extraction: EXTRACTION });
    expect(conv.chartDraftOf(of([v]))).toEqual({ rows: [], days: new Map() });
  });

  it('rows in document order (page, row), a day per box, its values as records on the item\'s stream', () => {
    const c = of([
      mucus('p2', 1, 3, '6C', { page: 2 }), mucus('r2', 2, 1, '4'), mucus('r1b', 1, 4, '8C', { frequency: 'X2' }), bleeding('r1a', 1, 2, 0.35), mucus('r1c', 1, 2, '10KL')
    ]);
    const draft = conv.chartDraftOf(c);
    expect(draft.rows.map((r) => r.id)).toEqual(['att1:1:1', 'att1:1:2', 'att1:2:1']);
    const [one] = draft.rows;
    expect(one.days.map((d) => d.day)).toEqual([2, 4]);
    expect(one.days[0]).toMatchObject({ state: 'draft', ref: { candidateIds: ['r1a', 'r1c'], notReadIds: [], attachmentId: 'att1', anchor: { page: 1 } } });
    expect(one.days[0].events).toEqual([
      { id: 'r1a', streamIds: ['body-vulva-bleeding'], type: 'ratio/proportion', content: 0.35, time: timeOf(2) },
      { id: 'r1c', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('10KL'), time: timeOf(2) }
    ]);
    expect(draft.days.get('att1:1:1')!.get(4)!.candidateIds).toEqual(['r1b']);
    expect(conv.chartDraftOf(c, { streamOf: (k) => `s-${k}` }).rows[0].days[0].events[0].streamIds).toEqual(['s-body-vulva-bleeding']);
  });

  it('states: edited, incomplete, unread, draft; values skipped, in her record, asked for or read again are left out', () => {
    const skipped = mucus('s', 1, 5, '2');
    const dup = mucus('d', 1, 6, '2');
    const old = mucus('o', 1, 7, '2');
    const fixed = mucus('f', 1, 8, '4');
    const items = [
      mucus('a', 1, 1, '10KL'), mucus('b', 1, 2, '8C'), notRead('nb', 1, 2), notRead('nc', 1, 3), skipped, dup, old,
      { ...mucus('o2', 1, 7, '6C'), content: { ...mucus('o2', 1, 7, '6C').content, replaces: 'o' } }, fixed,
      answer(skipped, 'skip', { candidateIds: ['s'] }), answer(dup, 'duplicate', { candidateIds: ['d'] }),
      answer(fixed, 'correct', { candidateIds: ['f'], written: [{ candidateId: 'f', eventId: 'w-f' }] })
    ];
    const c = of(items);
    expect(c.proposedValues.find((p) => p.candidateId === 'f')!.state).toBe('corrected');
    const { rows } = conv.chartDraftOf(c, { written: (id) => (id === 'w-f' ? { type: MUCUS, content: mucusContent('10KL') } : null) });
    const states = Object.fromEntries(rows[0].days.map((d) => [d.day, d.state]));
    expect(states).toEqual({ 1: 'draft', 2: 'incomplete', 3: 'unread', 7: 'draft', 8: 'edited' });
    const day = (n: number) => rows[0].days.find((d) => d.day === n)!;
    expect(day(2).ref).toMatchObject({ candidateIds: ['b'], notReadIds: ['nb'] });
    expect(day(3).events).toEqual([]);
    expect(day(3).ref).toMatchObject({ candidateIds: [], notReadIds: ['nc'] });
    expect(day(7).ref).toMatchObject({ candidateIds: ['o2'] });
    // her correction is drawn, not the proposal; without her record, the proposal
    expect(day(8).events[0].content).toEqual(mucusContent('10KL'));
    expect(conv.chartDraftOf(c).rows[0].days.find((d) => d.day === 8)!.events[0].content).toEqual(mucusContent('4'));
    // a box not read, once skipped, is gone
    expect(conv.chartDraftOf(of([...items, answer(items[3], 'skip', { candidateIds: ['nc'] }, 300)])).rows[0].days.map((d) => d.day)).not.toContain(3);
  });

  it('a row is dated by her answer to its which-row-date, else undated; the row ref names its question', () => {
    const q1 = rowQ(1);
    const q2 = rowQ(2);
    const q3 = rowQ(3);
    const c = of([q1, q2, q3, mucus('a', 1, 1, '4'), mucus('b', 2, 1, '4', { dated: false }), mucus('c', 3, 1, '4', { dated: false }),
      dayAnswer(q1, '2026-01-05'), answer(q3, 'confirm', { timePrecision: 'unknown' })]);
    const { rows } = conv.chartDraftOf(c);
    expect(rows.map((r) => r.startDate)).toEqual(['2026-01-05', undefined, undefined]);
    expect(rows[0].ref).toEqual({ questionId: q1.id, anchor: anchor(1, 1), attachmentId: 'att1', page: 1, row: 1, state: 'dated', notKeptDay: null, suggestedDay: null });
    // 0.77.0: row 2 asked, its day pre-filled from row 1 (one box, 5 January)
    expect(rows[1].ref).toMatchObject({ questionId: q2.id, state: 'asked', suggestedDay: '2026-01-06' });
  });

  it('B-2026-11-27-35: a re-shared chart, its row partly in her record, is drawn to its last box', () => {
    // days 1 to 11 still to check, 12 to 29 already in her record (her app marked them duplicate)
    const items: any[] = [];
    for (let day = 1; day <= 29; day++) items.push(mucus('m' + day, 1, day, '4'));
    for (let day = 12; day <= 29; day++) items.push(answer(items[day - 1], 'duplicate', { candidateIds: ['m' + day], basis: 'existing-value' }));
    // a row of which every value is in her record is still drawn
    const [r2, r2b] = [mucus('r2', 2, 1, '4'), mucus('r2b', 2, 20, '4')];
    items.push(r2, r2b, answer(r2, 'duplicate', { candidateIds: ['r2'] }), answer(r2b, 'duplicate', { candidateIds: ['r2b'] }));
    const { rows } = conv.chartDraftOf(of(items));
    expect(rows[0].days.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rows[0].length).toBe(29);
    expect(rows[1]).toMatchObject({ id: 'att1:1:2', days: [], length: 20 });
  });

  it('a row day is suggested from the row above: the day after its last box (D64; 0.77.0 hds-lib suggestedRowDays)', () => {
    const q1 = rowQ(1);
    const q2 = rowQ(2);
    const q3 = rowQ(3);
    // 4.66.0: every row's values are read at once, undated until her day (a row with no value is not asked a day)
    const base = [q1, q2, q3, mucus('a', 1, 1, '4'), mucus('b', 1, 27, '4'), mucus('z', 1, 29, '4'), dayAnswer(q1, '2026-01-05'),
      mucus('r2', 2, 1, '4', { dated: false }), mucus('r3', 3, 1, '4', { dated: false })];
    const qv = (c: any, q: any) => c.questions.find((x: any) => x.item.id === q.id);
    let c = of(base);
    // row 1: 5 January to 2 February (29 boxes): row 2 starts on 3 February
    expect(conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')).toBe('2026-02-03');
    // 4.66.0: a row above ending on a box not read gives no day (its end is not known)
    const ends = of([q1, q2, mucus('a', 1, 1, '4'), mucus('b', 1, 27, '4'), notRead('n', 1, 29), dayAnswer(q1, '2026-01-05'), mucus('r2', 2, 1, '4', { dated: false })]);
    expect(conv.suggestedRowDay(ends, qv(ends, q2), '2026-11-30')).toBeNull();
    // firstDay: the first asked row; an answered question never
    expect(conv.suggestedRowDay(c, qv(c, q1), '2026-11-30', '2026-01-05')).toBeNull();
    const fresh = of([q1, mucus('a', 1, 1, '4', { dated: false })]);
    expect(conv.suggestedRowDay(fresh, qv(fresh, q1), '2026-11-30', '2026-01-05')).toBe('2026-01-05');
    // row 3: row 2 not dated yet; row 1 has no row above; a day to come is never suggested
    expect(conv.suggestedRowDay(c, qv(c, q3), '2026-11-30')).toBeNull();
    expect(conv.suggestedRowDay(c, qv(c, q1), '2026-11-30')).toBeNull();
    expect(conv.suggestedRowDay(c, qv(c, q2), '2026-02-01')).toBeNull();
    // 4.66.0: row 2's day given, the contact still placing it: row 3's day at once, without waiting for the contact
    c = of([...base, dayAnswer(q2, '2026-02-04')]);
    expect(conv.suggestedRowDay(c, qv(c, q3), '2026-11-30')).toBe('2026-02-05');
    // only not-read boxes on the row above: its end is not known
    c = of([q1, q2, notRead('n1', 1, 1), notRead('n2', 1, 30), dayAnswer(q1, '2026-01-05'), mucus('r2', 2, 1, '4', { dated: false })]);
    expect(conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')).toBeNull();
    // row 1 skipped: nothing
    c = of([q1, q2, mucus('a', 1, 1, '4', { dated: false }), answer(q1, 'skip'), mucus('r2', 2, 1, '4', { dated: false })]);
    expect(conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')).toBeNull();
  });
});

describe('[CHART] ChartReview: the chart, the day she taps, her answers', () => {
  const recorded = [
    { id: 'r1', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('10KL', 'X2'), time: timeOf(1) },
    { id: 'r2', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('6C'), time: timeOf(2) }
  ];
  const fixed = () => mucus('a7', 1, 7, '4');
  function chart () {
    const q1 = rowQ(1);
    const q2 = rowQ(2);
    const a7 = fixed();
    return [
      q1, q2, dayAnswer(q1, '2026-01-05'),
      mucus('a1', 1, 1, '10KL', { frequency: 'X2' }), // the same as recorded
      mucus('a2', 1, 2, '8C'), // recorded otherwise
      mucus('a3', 1, 3, '4'), bleeding('a3b', 1, 3, 0.35),
      mucus('a4', 1, 4, '2'),
      mucus('a5', 1, 5, '10KL'), notRead('n5', 1, 5),
      notRead('n6', 1, 6),
      a7, answer(a7, 'correct', { candidateIds: ['a7'], written: [{ candidateId: 'a7', eventId: 'w7' }] }),
      mucus('a8', 1, 8, '6C', { status: 'check' }),
      mucus('b1', 2, 1, '4', { dated: false }),
      notRead('bn2', 2, 2)
    ];
  }
  const dayOf = (e: any) => new Date(e.time * 1000).toISOString().slice(0, 10);
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const review = (a: any, extra: Record<string, any> = {}, items = chart()) => (
    <conv.ChartReview conversation={of(items)} actions={a} recorded={recorded} dayOf={dayOf} today='2026-02-01' sourceOf={sourceOf} lang='en' {...extra} />
  );

  it('draws the rows, one dated with her records beside it, one undated; a day the same as hers is answered "already in my record"', async () => {
    const a = actions();
    await render(review(a));
    expect(container.querySelectorAll('.hdsfc-cycle')).toHaveLength(2);
    expect(container.querySelector('.hdsfc-cycle .hdsfc-title')!.textContent).toContain('Row 1, from January 5, 2026');
    expect(container.querySelector('td[data-relation="same"]')).not.toBeNull();
    for (const n of [2, 3, 4, 5, 6, 8]) expect(dayButton(0, n), `day ${n}`).not.toBeNull();
    // corrected and nothing left to answer
    expect(dayButton(0, 7)).toBeNull();
    // 0.77.0 (4.66.0): an undated value is drawn, never one to answer; the box not read beside it is
    expect(dayButton(1, 1)).toBeNull();
    expect(dayButton(1, 2)).not.toBeNull();
    expect(container.textContent).toContain('Tap a day on the chart to check it.');
    await click(dayButton(0, 1));
    expect(button('Confirm', detail()!)).toBeNull();
    await click(button('Already in my record', detail()!));
    expect(a.dismiss).toHaveBeenCalledWith(['a1'], 'duplicate', expect.any(Number));
  });

  it('B-2026-11-30-10 (data-model 4.59.1): a code with no frequency says none is written on that value, never that the box was not read', async () => {
    const q1 = rowQ(1);
    await render(review(actions(), {}, [q1, dayAnswer(q1, '2026-01-05'), mucus('w1', 1, 1, '10KL')]));
    await click(dayButton(0, 1));
    expect(detail()!.querySelector('[data-candidate="w1"] [data-no-frequency]')!.textContent).toBe('No frequency (X1, X2, X3, AD) is written in this box.');
    expect(detail()!.textContent).not.toContain('Part of this box was not read');
  });

  it('a box read in part whose code has its frequency says a part of it was not read', async () => {
    const q1 = rowQ(1);
    await render(review(actions(), {}, [q1, dayAnswer(q1, '2026-01-05'), mucus('f1', 1, 1, '10KL', { frequency: 'X2' }), notRead('nf', 1, 1)]));
    await click(dayButton(0, 1));
    expect(detail()!.textContent).toContain('Part of this box was not read');
    expect(detail()!.textContent).not.toContain('No frequency');
  });

  it('B-2026-11-27-35: a row whose last days are in her record is drawn to its last box', async () => {
    const q1 = rowQ(1);
    const items: any[] = [q1, dayAnswer(q1, '2026-01-05')];
    for (let day = 1; day <= 20; day++) items.push(mucus('m' + day, 1, day, '4'));
    for (let day = 12; day <= 20; day++) items.push(answer(items[day + 1], 'duplicate', { candidateIds: ['m' + day] }));
    await render(review(actions(), {}, items));
    expect(container.querySelector('.hdsfc-cycle .hdsfc-title')!.textContent).toContain('20 days');
    expect(dayButton(0, 11)).not.toBeNull();
  });

  it('the day\'s detail sits under its own row, before the next row and the legend; it follows the day to another row', async () => {
    await render(review(actions()));
    const cycles = () => [...container.querySelectorAll('.hdsfc-cycle')];
    const legend = () => container.querySelector('.hdsfc-chart > .hdsfc-note')!;
    const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    await click(dayButton(0, 3));
    expect(cycles()[0].contains(detail())).toBe(true);
    expect(before(detail()!, cycles()[1])).toBe(true);
    expect(before(detail()!, legend())).toBe(true);
    expect(container.querySelectorAll('[data-chart-day]')).toHaveLength(1);
    expect(container.textContent).not.toContain('Tap a day on the chart to check it.');
    await click(dayButton(1, 2));
    expect(cycles()[1].contains(detail())).toBe(true);
    expect(cycles()[0].querySelector('[data-chart-day]')).toBeNull();
  });

  it('her records on days outside the chart\'s rows are not said as "not on the chart"', async () => {
    const elsewhere = { id: 'r9', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('6C'), time: timeOf(-40) };
    await render(review(actions(), { recorded: [...recorded, elsewhere] }));
    expect(container.querySelectorAll('.hdsfc-cycle')).toHaveLength(2);
    expect(container.textContent).not.toContain('not on the chart');
  });

  it('a draft day: Confirm with its values, Change one, Not on my chart; then the next day to check', async () => {
    const a = actions();
    await render(review(a));
    await click(dayButton(0, 3));
    const d = detail()!;
    expect(d.textContent).toContain('Row 1, box 3: 4');
    expect(d.textContent).toContain('Row 1, box 3: L');
    expect(d.querySelector('[role="region"]')).not.toBeNull();
    expect(buttons(d).filter((b) => b.textContent === 'Change').map((b) => b.getAttribute('aria-label'))).toEqual(['Change Row 1, box 3: 4', 'Change Row 1, box 3: L']);
    expect(button('Keep mine', d)).toBeNull();
    await click(button('Confirm', d));
    expect(a.confirm).toHaveBeenCalledWith(['a3', 'a3b'], expect.any(Number));
    expect(detail()!.getAttribute('data-chart-day')).toMatch(/:4$/);
    await click(button('Not on my chart', detail()!));
    expect(a.dismiss).toHaveBeenCalledWith(['a4'], 'skip', expect.any(Number));
  });

  it('Change opens the value\'s own editor and corrects that value only', async () => {
    const a = actions();
    await render(review(a));
    await click(dayButton(0, 3));
    await click(buttons(detail()!).find((b) => b.getAttribute('aria-label') === 'Change Row 1, box 3: L')!);
    const input = container.querySelector<HTMLInputElement>('input[aria-label="the value"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0.55');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button('Save'));
    expect(a.correct).toHaveBeenCalledWith('a3b', expect.objectContaining({ itemKey: 'body-vulva-bleeding', content: 0.55 }), expect.any(Number));
  });

  it('a value she corrected from this chart is never "recorded otherwise": the day\'s other value stays to confirm', async () => {
    const a9 = mucus('a9', 1, 9, '2', { frequency: 'X1' });
    const items = [...chart(), a9, answer(a9, 'correct', { candidateIds: ['a9'], written: [{ candidateId: 'a9', eventId: 'w9' }] }), bleeding('a9b', 1, 9, 0.35)];
    const mine = { id: 'w9', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('2', 'X2'), time: timeOf(9) };
    const a = actions();
    await render(review(a, { recorded: [...recorded, mine] }, items));
    expect(container.querySelector('td[data-relation="differs"] .hdsfc-sr')?.textContent ?? '').not.toMatch(/^Day 9,/);
    await click(dayButton(0, 9));
    const d = detail()!;
    expect(d.textContent).not.toContain('You recorded this day otherwise.');
    expect(button('Keep mine', d)).toBeNull();
    await click(button('Confirm', d));
    expect(a.confirm).toHaveBeenCalledWith(['a9b'], expect.any(Number));
  });

  it('recorded otherwise: Keep mine; Replace only with onReplace, after a second step, confirm then the host removes hers', async () => {
    const a = actions();
    await render(review(a));
    await click(dayButton(0, 2));
    expect(detail()!.textContent).toContain('You recorded this day otherwise.');
    expect(button('Confirm', detail()!)).toBeNull();
    expect(button('Replace with the chart’s')).toBeNull();
    await click(button('Keep mine'));
    expect(a.dismiss).toHaveBeenCalledWith(['a2'], 'duplicate', expect.any(Number));

    const b = actions();
    const onReplace = vi.fn(async (..._a: any[]) => true);
    await render(review(b, { onReplace }));
    await click(dayButton(0, 2));
    await click(button('Replace with the chart’s'));
    expect(b.confirm).not.toHaveBeenCalled();
    expect(detail()!.textContent).toContain('Remove your record of January 6, 2026?');
    await click(button('Cancel', detail()!));
    expect(button('Keep mine')).not.toBeNull();
    await click(button('Replace with the chart’s'));
    await click(button('Yes, remove mine'));
    expect(b.confirm).toHaveBeenCalledWith(['a2'], expect.any(Number));
    expect(onReplace).toHaveBeenCalledWith({ candidateIds: ['a2'], recordedEvents: [recorded[1]] });
    expect(b.confirm.mock.invocationCallOrder[0]).toBeLessThan(onReplace.mock.invocationCallOrder[0]);

    // the host kept hers: said, nothing else removed
    const c = actions();
    await render(review(c, { onReplace: vi.fn(async () => false) }));
    await click(dayButton(0, 2));
    await click(button('Replace with the chart’s'));
    await click(button('Yes, remove mine'));
    expect(detail()!.textContent).toContain('your own record was kept');
  });

  it('[MGD-C1] a delegate (managed actions) is never offered Replace with the chart\'s, even with onReplace: Keep mine only', async () => {
    const m = { ...actions(), managed: { role: 'other' } };
    const onReplace = vi.fn(async () => true);
    await render(review(m, { onReplace }));
    await click(dayButton(0, 2));
    expect(button('Replace with the chart’s')).toBeNull();
    expect(button('Keep mine')).not.toBeNull();
    expect(container.querySelector('[data-delegate-confirms]')?.textContent).toContain('confirmed by a delegate');
    expect(onReplace).not.toHaveBeenCalled();
  });

  it('[HOV-C1] D70, a professional\'s check for her: Send to {name}, Keep hers, Not on the chart, no Replace, what was sent marked', async () => {
    const a4 = mucus('a4', 1, 4, '2');
    const items = [...chart().filter((x: any) => x.content?.candidateId !== 'a4'), a4, answer(a4, 'skip', { candidateIds: ['a4'] }), mucus('a4x', 1, 4, '0')];
    const h = { ...actions(), handOver: { name: 'Ana', sent: new Set(['a4']) } };
    const onReplace = vi.fn(async () => true);
    await render(review(h, { onReplace }, items));
    expect(container.querySelector('[data-hand-over]')?.textContent).toBe('What you check here is sent to Ana, who saves it in one tap. Nothing is saved on your account.');
    await click(dayButton(0, 3));
    expect(detail()!.textContent).toContain('Read on the chart');
    expect(button('Confirm', detail()!)).toBeNull();
    await click(button('Send to Ana', detail()!));
    expect(h.confirm).toHaveBeenCalledWith(['a3', 'a3b'], expect.any(Number));
    await click(dayButton(0, 2));
    expect(detail()!.textContent).toContain('Ana recorded this day otherwise. That record stays.');
    expect(button('Replace with the chart’s')).toBeNull();
    await click(button('Keep Ana’s'));
    expect(h.dismiss).toHaveBeenCalledWith(['a2'], 'duplicate', expect.any(Number));
    await click(dayButton(0, 1));
    expect(button('Already in Ana’s record', detail()!)).not.toBeNull();
    await click(dayButton(0, 4));
    expect(detail()!.querySelector('[data-candidate="a4"] [data-hand-over-sent]')?.textContent).toBe('Sent to Ana');
    expect(button('Not on the chart', detail()!)).not.toBeNull();
    expect(onReplace).not.toHaveBeenCalled();
  });

  it('a box not read: Enter this day (the host\'s form) or Skip; part not read is said, and Confirm covers the part read', async () => {
    const a = actions();
    const onEnterDay = vi.fn();
    await render(review(a, { onEnterDay }));
    await click(dayButton(0, 6));
    expect(detail()!.textContent).toContain('This box has writing that was not read');
    expect(button('Confirm', detail()!)).toBeNull();
    await click(button('Enter this day'));
    expect(onEnterDay).toHaveBeenCalledWith({ date: '2026-01-10', candidateIds: ['n6'] });
    expect(a.dismiss).not.toHaveBeenCalled();
    await click(button('Skip', detail()!));
    expect(a.dismiss).toHaveBeenCalledWith(['n6'], 'skip', expect.any(Number));

    await click(dayButton(0, 5));
    // a part not read, and its code has no frequency: both are said (data-model 4.59.1)
    expect(detail()!.textContent).toContain('Part of this box was not read');
    expect(detail()!.textContent).toContain('No frequency (X1, X2, X3, AD) is written in this box.');
    await click(button('Confirm', detail()!));
    expect(a.confirm).toHaveBeenCalledWith(['a5'], expect.any(Number));
  });

  it('an undated row: no confirm, its first day asked first; no Enter this day without a day', async () => {
    const a = actions();
    await render(review(a, { onEnterDay: vi.fn() }));
    expect(container.querySelector('[data-chart-row-undated]')!.textContent).toContain('Row 2: its first day is not answered yet');
    expect(container.querySelectorAll('[data-chart-row-confirm]')).toHaveLength(1);
    // 0.77.0 (4.66.0): its undated value offers no answer at all (0.76.0: Confirm off, "Not on my chart" on)
    expect(dayButton(1, 1)).toBeNull();
    await click(dayButton(1, 2));
    expect(button('Confirm', detail()!)).toBeNull();
    expect(button('Not on my chart', detail()!)).toBeNull();
    expect(button('Enter this day')).toBeNull();
    await click(button('Skip', detail()!));
    expect(a.dismiss).toHaveBeenCalledWith(['bn2'], 'skip', expect.any(Number));
    await render(review(a, { onEnterDay: vi.fn() }, [rowQ(2), notRead('m1', 2, 1)]));
    await click(dayButton(0, 1));
    expect(button('Enter this day')).toBeNull();
    expect(button('Skip', detail()!)).not.toBeNull();
  });

  it('a row confirm shows the row on her document first, then covers its days read in full that she did not record', async () => {
    const a = actions();
    await render(review(a));
    expect(container.querySelector('[data-chart-row-check]')).toBeNull();
    await click(button('Confirm Row 1 at once (3 days)'));
    const check = container.querySelector('[data-chart-row-check]')!;
    expect(check.querySelector('[role="region"]')!.getAttribute('aria-label')).toBe('Your document, Row 1');
    expect(a.confirm).not.toHaveBeenCalled();
    // the row is named in the line and on the button (Mater Fecunda: "Confirm the day" read as the day's own confirm)
    expect(check.textContent).toContain('Row 1: look at the row on your chart first.');
    await click(button('Confirm the 3 days of Row 1', check));
    // never the same, the different, the part read, the not read, the corrected
    expect(a.confirm).toHaveBeenCalledWith(['a3', 'a3b', 'a4', 'a8'], expect.any(Number));
    expect(container.querySelector('[data-chart-row-check]')).toBeNull();
  });

  it('a refusal is said on its day, marked on the chart and counted above it; the day stays shown', async () => {
    const a = actions();
    a.confirm.mockResolvedValueOnce({ ok: true, refused: [{ candidateId: 'a3b', reason: 'changed-since-shown' }] } as any);
    await render(review(a));
    await click(dayButton(0, 3));
    await click(button('Confirm', detail()!));
    expect(detail()!.getAttribute('data-chart-day')).toMatch(/:3$/);
    expect(detail()!.querySelector('[role="alert"]')!.textContent).toBe('This was updated meanwhile: look at it again.');
    expect(container.querySelector('[data-chart-refused-count]')!.textContent).toBe('1 value was not saved: its day is marked “!”.');
    expect(dayButton(0, 3)!.closest('td')!.querySelector('[data-chart-refused]')).not.toBeNull();
    expect(dayButton(0, 4)!.closest('td')!.querySelector('[data-chart-refused]')).toBeNull();
    // a whole failure is said on each day it covered
    a.dismiss.mockResolvedValueOnce({ ok: false, reason: 'write-failed' } as any);
    await click(dayButton(0, 4));
    await click(button('Not on my chart', detail()!));
    expect(detail()!.querySelector('[role="alert"]')!.textContent).toBe('This could not be done. Try again.');
    expect(container.querySelector('[data-chart-refused-count]')!.textContent).toContain('2 values were not saved');
  });

  it('busy: one answer at a time, its buttons off until it is done; Previous and Next move between days to check', async () => {
    const a = actions();
    let release: (v: any) => void = () => {};
    a.confirm.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    await render(review(a));
    await click(dayButton(0, 3));
    await click(button('Confirm', detail()!));
    expect((button('Not on my chart', detail()!) as HTMLButtonElement).disabled).toBe(true);
    await click(button('Not on my chart', detail()!));
    expect(a.dismiss).not.toHaveBeenCalled();
    await act(async () => { release({ ok: true }); });
    expect(detail()!.getAttribute('data-chart-day')).toMatch(/:4$/);
    await click(button('Previous'));
    expect(detail()!.getAttribute('data-chart-day')).toMatch(/:3$/);
    await click(button('Next'));
    expect(detail()!.getAttribute('data-chart-day')).toMatch(/:4$/);
  });

  it('read-only without actions; nothing drawn for a document that is no dated grid', async () => {
    await render(review(null));
    await click(dayButton(0, 3));
    expect(button('Confirm', detail()!)).toBeNull();
    expect(button('Not on my chart')).toBeNull();
    expect(container.querySelector('[data-chart-row-confirm]')).toBeNull();
    const plain = item('proposed-value', { candidateId: 'c1', proposal: { itemKey: 'body-vulva-bleeding', type: 'ratio/proportion', content: 0.35, time: 1 }, status: 'clear', extraction: EXTRACTION });
    await render(review(actions(), {}, [plain]));
    expect(container.querySelector('[data-chart-review]')).toBeNull();
  });

  describe('[HOST] 0.76.0 (D80): a host following the selection on its own picture', () => {
    const cycles = () => [...container.querySelectorAll('.hdsfc-cycle')];
    const rerender = async (ui: React.ReactElement) => { await act(async () => { root!.render(ui); }); };

    it('[HOST-1] uncontrolled: onSelect says each box the review selects (a tap, the next after an answer); the layout is unchanged', async () => {
      const a = actions();
      const onSelect = vi.fn();
      await render(review(a, { onSelect }));
      await click(dayButton(0, 3));
      expect(onSelect).toHaveBeenLastCalledWith({
        cycleId: expect.any(String), day: 3, date: '2026-01-07', candidateIds: ['a3', 'a3b'], notReadIds: [], askIds: [], stampIds: [],
        anchor: expect.objectContaining({ attachmentId: 'att1', page: 1, bbox: [6, 85, 2, 4] })
      });
      expect(cycles()[0].contains(detail())).toBe(true);
      expect(detail()!.querySelector('[role="region"]')).not.toBeNull();
      await click(button('Confirm', detail()!));
      expect(onSelect.mock.calls.at(-1)![0]).toMatchObject({ day: 4, candidateIds: ['a4'] });
      await click(dayButton(0, 6));
      expect(onSelect.mock.calls.at(-1)![0]).toMatchObject({ day: 6, candidateIds: [], notReadIds: ['n6'] });
    });

    it('[HOST-2] controlled: the panel follows `selected` only; a tap or an answer asks the host; a host change closes an open editor', async () => {
      const a = actions();
      const onSelect = vi.fn();
      await render(review(a, { onSelect, selected: null }));
      expect(detail()).toBeNull();
      expect(container.textContent).toContain('Tap a day on the chart to check it.');
      await click(dayButton(0, 3));
      const sel = onSelect.mock.calls.at(-1)![0];
      expect(sel.day).toBe(3);
      expect(detail()).toBeNull();
      await rerender(review(a, { onSelect, selected: { cycleId: sel.cycleId, day: 3 } }));
      expect(detail()!.getAttribute('data-chart-day')).toMatch(/:3$/);
      await click(buttons(detail()!).find((b) => b.textContent === 'Change')!);
      expect(container.querySelector('input[aria-label="the value"]')).not.toBeNull();
      // the host's click on its picture selects box 4: the editor of box 3 does not follow
      await rerender(review(a, { onSelect, selected: { cycleId: sel.cycleId, day: 4 } }));
      expect(detail()!.getAttribute('data-chart-day')).toMatch(/:4$/);
      expect(container.querySelector('input[aria-label="the value"]')).toBeNull();
      const calls = onSelect.mock.calls.length;
      await click(button('Confirm', detail()!));
      expect(a.confirm).toHaveBeenCalledWith(['a4'], expect.any(Number));
      expect(onSelect.mock.calls.length).toBe(calls + 1);
      expect(detail()!.getAttribute('data-chart-day')).toMatch(/:4$/, 'waits for the host');
    });

    it('[HOST-3] showCrop={false}: no crop in the day\'s panel; a row check keeps its own', async () => {
      await render(review(actions(), { showCrop: false }));
      await click(dayButton(0, 3));
      expect(detail()!.querySelector('[role="region"]')).toBeNull();
      await click(container.querySelector('[data-chart-row-confirm]'));
      expect(container.querySelector('[data-chart-row-check] [role="region"]')).not.toBeNull();
    });

    it('[HOST-4] renderDayPanel: the panel where the host puts it, never under its row', async () => {
      const renderDayPanel = vi.fn((panel: React.ReactNode, sel: any) => <div data-host-panel={sel?.day ?? 'none'}>{panel}</div>);
      await render(review(actions(), { renderDayPanel }));
      expect(container.querySelector('[data-host-panel="none"]')!.textContent).toContain('Tap a day on the chart to check it.');
      await click(dayButton(0, 3));
      const host = container.querySelector('[data-host-panel="3"]')!;
      expect(host.contains(detail())).toBe(true);
      expect(cycles().some((c) => c.contains(detail()))).toBe(false);
      expect(container.querySelectorAll('[data-chart-day]')).toHaveLength(1);
    });
  });
});

describe('[C5] 0.77.0 (data-model 4.66.0, D84): a chart page read in one pass', () => {
  const undated = (id: string, row: number, column: number) => mucus(id, row, column, '4', { dated: false });
  /** A question the contact rewrote after her answer (it handed her day back) */
  const rewritten = (q: any, at = 300) => ({ ...q, modified: at });
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const show = (items: any[], a: any, extra: Record<string, any> = {}) => (
    <conv.ChartReview conversation={of(items)} actions={a} today='2026-11-30' sourceOf={sourceOf} lang='en' contactName='HDS Reader' {...extra} />
  );
  const rowOf = (id: string) => container.querySelector(`[data-chart-row-state="${id}"]`);
  const setInput = async (input: HTMLInputElement, v: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('[C5-1] chartDraftOf: start dates and states for asked, checking, dated, day not kept, set aside, and after done', () => {
    const [q1, q2, q3, q4, q5, q6] = [rowQ(1), rowQ(2), rowQ(3), rowQ(4), rowQ(5), rowQ(6)];
    const items = [
      q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), // dated
      q2, undated('u2', 2, 1), undated('u2b', 2, 3), // asked
      q3, undated('u3', 3, 1), dayAnswer(q3, '2026-03-01'), // checking: her day given, values still undated
      rewritten(q4), undated('u4', 4, 1), dayAnswer(q4, '2026-04-01'), // day not kept
      q5, undated('u5', 5, 1), answer(q5, 'skip'), // set aside
      q6, notRead('n6', 6, 4, ), dayAnswer(q6, '2026-06-01') // after done: only a box not read left, her day kept
    ];
    const { rows } = conv.chartDraftOf(of(items), { today: '2026-11-30' });
    expect(rows.map((r) => [(r.ref as any).row, (r.ref as any).state, r.startDate])).toEqual([
      [1, 'dated', '2026-01-05'], [2, 'asked', undefined], [3, 'checking', undefined], [4, 'day-not-kept', undefined],
      [5, 'set-aside', undefined], [6, 'checking', '2026-06-01']
    ]);
    expect((rows[3].ref as any).notKeptDay).toBe('2026-04-01');
    // row 2 follows row 1 (two boxes, 5 and 6 January): 7 January, pre-filled, never an answer
    expect((rows[1].ref as any).suggestedDay).toBe('2026-01-07');
    // a row dated by its values, whatever her answer says; a day asked on box 3
    const q7 = item('question', { code: 'which-row-date', context: { grid: { row: 1, column: 3 }, anchor: anchor(1, 3) } });
    expect(conv.chartDraftOf(of([q7, notRead('n7', 1, 5), dayAnswer(q7, '2026-01-07')])).rows[0].startDate).toBe('2026-01-05');
    expect(conv.chartDraftOf(of([q1, mucus('d1', 1, 1, '4'), dayAnswer(q1, '2026-02-02')])).rows[0].startDate).toBe('2026-01-05');
  });

  it('[C5-2] undated values are shown as read, never answered, never "not read"; one line per row state', async () => {
    const [q1, q2, q3, q4] = [rowQ(1), rowQ(2), rowQ(3), rowQ(4)];
    const items = [
      q1, undated('u1', 1, 1), undated('u1b', 1, 2), notRead('n1', 1, 3), // asked
      q2, undated('u2', 2, 1), dayAnswer(q2, '2026-02-01'), // checking: Confirm was on in 0.76.0
      rewritten(q3), undated('u3', 3, 1), dayAnswer(q3, '2026-03-01'), // day not kept
      q4, undated('u4', 4, 1), answer(q4, 'skip') // set aside
    ];
    const a = actions();
    const onSelect = vi.fn();
    await render(show(items, a, { onEnterDay: vi.fn(), onSelect }));
    expect(container.querySelector('[data-chart-row-undated]')!.textContent).toContain('Row 1: its first day is not answered yet');
    expect(rowOf('checking')!.textContent).toBe('Row 2: HDS Reader is placing the days.');
    expect(rowOf('day-not-kept')!.textContent).toBe('Row 3: March 1, 2026 was not kept. It does not fit the dates written on the row, or the rows around it. Give the day again.');
    expect(rowOf('set-aside')!.textContent).toBe('Row 4 has no day. Its values cannot be saved.');
    // only the box not read is one to answer
    expect([dayButton(0, 1), dayButton(0, 2), dayButton(1, 1), dayButton(2, 1), dayButton(3, 1)]).toEqual([null, null, null, null, null]);
    expect(dayButton(0, 3)).not.toBeNull();
    // a host selecting an undated box (its own picture, D80): the value as read, no answer on it
    const cycleId = conv.chartDraftOf(of(items)).rows[1].id;
    await render(show(items, a, { selected: { cycleId, day: 1 }, onEnterDay: vi.fn() }));
    const d = detail()!;
    expect(d.querySelector('[data-candidate="u2"]')!.textContent).toContain('Row 2, box 1: 4');
    expect(d.querySelector('[data-chart-undated]')).not.toBeNull();
    expect(d.textContent).not.toMatch(/not read/i);
    expect(d.textContent).not.toContain('Nothing is left to answer');
    for (const t of ['Confirm', 'Change', 'Not on my chart', 'Skip', 'Enter this day']) expect(button(t, d), t).toBeNull();
    expect(a.confirm).not.toHaveBeenCalled();
    expect(container.querySelector('[data-chart-row-confirm]')).toBeNull();
  });

  it('[C5-3] askRowDays: the row\'s day in the row, pre-filled from firstDay, saved in one tap; the next row\'s day at once', async () => {
    const [q1, q2] = [rowQ(1), rowQ(2)];
    const base = [q1, undated('u1', 1, 1), undated('u1b', 1, 2), q2, undated('u2', 2, 1)];
    const a = actions();
    await render(show(base, a, { askRowDays: true, firstDay: '2026-01-05' }));
    expect(rowOf('asked')!.textContent).toBe('Row 1: day not given yet.');
    const ask1 = container.querySelector('[data-chart-row-ask]')!;
    expect(ask1.querySelector('[role="region"]')).not.toBeNull();
    expect(ask1.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('2026-01-05');
    expect(ask1.querySelector('[data-row-day-suggested]')!.textContent).toContain('the first day given for this chart');
    // row 2 waits for row 1's day: asked, nothing pre-filled
    const asks = () => [...container.querySelectorAll('[data-chart-row-ask]')];
    expect(asks()).toHaveLength(2);
    expect(asks()[1].querySelector<HTMLInputElement>('input')!.value).toBe('');
    await click(button('Save', ask1));
    expect(a.answer).toHaveBeenCalledWith(q1.id, { action: 'confirm', time: Date.parse('2026-01-05T12:00:00Z') / 1000, timePrecision: 'day' }, expect.any(Number));
    // the host reads the conversation again: row 1 is placed by the contact, row 2's day is there at once (6 + 1)
    await act(async () => { root!.render(show([...base, dayAnswer(q1, '2026-01-05')], a, { askRowDays: true, firstDay: '2026-01-05' })); });
    expect(rowOf('checking')).not.toBeNull();
    expect(asks()).toHaveLength(1);
    expect(asks()[0].querySelector<HTMLInputElement>('input')!.value).toBe('2026-01-07');
    expect(asks()[0].querySelector('[data-row-day-suggested]')!.textContent).toContain('the day after row 1 ends');
    await click(button('Skip', asks()[0]));
    expect(a.answer).toHaveBeenLastCalledWith(q2.id, { action: 'skip' }, expect.any(Number));
  });

  it('[C5-4] askRowDays: a day that would not be kept is said and not sent; a day handed back is never pre-filled again', async () => {
    const [q1, q2] = [rowQ(1), rowQ(2)];
    const a = actions();
    // row 1 dated 5 to 6 January; row 2 asked
    const items = [q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), q2, undated('u2', 2, 1), undated('u2b', 2, 2)];
    await render(show(items, a, { askRowDays: true }));
    const ask = container.querySelector('[data-chart-row-ask]')!;
    const input = ask.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('2026-01-07');
    await setInput(input, '2026-01-05');
    await click(button('Save', ask));
    expect(ask.querySelector('[data-row-day-refused]')!.textContent).toBe('With this day, the row would start on or before the first day of the row above. Check the day.');
    await setInput(input, '2026-11-30');
    await click(button('Save', ask));
    expect(ask.querySelector('[data-row-day-refused="after-today"]')).not.toBeNull();
    expect(a.answer).not.toHaveBeenCalled();
    // 7 January handed back: said, and not pre-filled again
    const back = [q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), rewritten(q2), undated('u2', 2, 1), dayAnswer(q2, '2026-01-07')];
    await render(show(back, a, { askRowDays: true }));
    expect(rowOf('day-not-kept')!.textContent).toContain('January 7, 2026 was not kept');
    expect(container.querySelector<HTMLInputElement>('[data-chart-row-ask] input')!.value).toBe('');
  });

  it('[C5-5] QuestionCard: a row day refused before it is sent, with its reason; a day handed back named, never pre-filled', async () => {
    const [q1, q2] = [rowQ(1), rowQ(2)];
    const c = of([q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), q2, undated('u2', 2, 1)]);
    const onAnswer = vi.fn();
    const qv = (cv: any, q: any) => cv.questions.find((x: any) => x.item.id === q.id);
    await render(<conv.QuestionCard question={qv(c, q2)} contactName='HDS Reader' onAnswer={onAnswer} conversation={c} suggestedDay={conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')} />);
    const input = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(input.value).toBe('2026-01-07');
    await setInput(input, '2026-01-05');
    await click(button('Save'));
    expect(container.querySelector('[data-row-day-refused]')!.getAttribute('data-row-day-refused')).toBe('overlaps-row-above');
    expect(onAnswer).not.toHaveBeenCalled();
    await setInput(input, '2026-01-08');
    expect(container.querySelector('[data-row-day-refused]')).toBeNull();
    await click(button('Save'));
    expect(onAnswer).toHaveBeenCalledWith({ action: 'confirm', time: Date.parse('2026-01-08T12:00:00Z') / 1000, timePrecision: 'day' });

    const back = of([q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), rewritten(q2), undated('u2', 2, 1), dayAnswer(q2, '2026-01-07')]);
    await render(<conv.QuestionCard question={qv(back, q2)} contactName='HDS Reader' onAnswer={vi.fn()} conversation={back} suggestedDay='2026-01-07' />);
    expect(container.querySelector('[data-row-day-not-kept]')!.textContent).toContain('January 7, 2026 was not kept');
    expect(container.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('');
  });

  it('[C5-6] 0.93.0 (hds-lib 2.130.0): a row starting while the row above still runs is not refused, the contact judges it', async () => {
    const [q1, q2] = [rowQ(1), rowQ(2)];
    // row 1 dated 5 to 6 January; row 2 from 6 January overlaps its last day (B-2026-12-02-17)
    const c = of([q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05'), q2, undated('u2', 2, 1)]);
    const onAnswer = vi.fn();
    const qv = (cv: any, q: any) => cv.questions.find((x: any) => x.item.id === q.id);
    await render(<conv.QuestionCard question={qv(c, q2)} contactName='HDS Reader' onAnswer={onAnswer} conversation={c} suggestedDay={conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')} />);
    const input = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    await setInput(input, '2026-01-06');
    await click(button('Save'));
    expect(container.querySelector('[data-row-day-refused]')).toBeNull();
    expect(onAnswer).toHaveBeenCalledWith({ action: 'confirm', time: Date.parse('2026-01-06T12:00:00Z') / 1000, timePrecision: 'day' });
  });
});

describe('[C5b] 0.78.0: her day of an answered row changed in the row, while nothing of it is sent or saved', () => {
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const show = (items: any[], a: any, extra: Record<string, any> = {}) => (
    <conv.ChartReview conversation={of(items)} actions={a} today='2026-11-30' sourceOf={sourceOf} lang='en' contactName='HDS Reader' askRowDays {...extra} />
  );
  const undated = (id: string, row: number, column: number) => mucus(id, row, column, '4', { dated: false });
  /** A value of a row whose box 1 is `start` */
  const from = (id: string, row: number, column: number, start: string) => value(id, row, column, {
    itemKey: 'body-vulva-mucus-inspect', type: MUCUS, content: mucusContent('4'), time: Date.parse(start + 'T12:00:00Z') / 1000 + (column - 1) * 86400
  }, { printedValue: '4' });
  const dayAt = (q: any, day: string, at: number) => answer(q, 'confirm', { time: Date.parse(day + 'T12:00:00Z') / 1000, timePrecision: 'day' }, at);
  const setInput = async (input: HTMLInputElement, v: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const rowIds = (items: any[]) => conv.chartDraftOf(of(items)).rows.map((r) => r.id);
  const changeOf = (id: string) => container.querySelector<HTMLButtonElement>(`[data-chart-row-change="${id}"]`);
  const keptOf = (id: string) => container.querySelector(`[data-chart-row-day-kept="${id}"]`);
  const form = () => container.querySelector('[data-chart-row-change-ask]');
  /** Row 1 dated 5 to 6 January; row 2 answered 7 January, the contact still placing it */
  const rows12 = () => {
    const [q1, q2] = [rowQ(1), rowQ(2)];
    const d1 = from('d1', 1, 1, '2026-01-05');
    return { q1, q2, d1, items: [q1, d1, from('d2', 1, 2, '2026-01-05'), dayAnswer(q1, '2026-01-05'), q2, undated('u2', 2, 1), undated('u2b', 2, 2), dayAnswer(q2, '2026-01-07')] };
  };

  it('[C5b-1] offered on a checking and a dated row; her day pre-filled; an overlap refused; the new day sent as a confirm', async () => {
    const { q2, items } = rows12();
    const [r1, r2] = rowIds(items);
    const a = actions();
    await render(show(items, a));
    expect(changeOf(r1)!.textContent).toBe('Change the day');
    expect(changeOf(r2)!.getAttribute('aria-label')).toBe('Change the day of Row 2');
    expect(button('Confirm Row 1 at once (2 days)')).not.toBeNull();
    // row 2's day: hers, pre-filled; not sent again as is; Cancel, no Skip
    await click(changeOf(r2));
    const f = form()!;
    expect(f.getAttribute('data-chart-row-change-ask')).toBe(r2);
    expect(container.querySelector('[data-chart-row-ask]')).toBeNull();
    const input = f.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(input.value).toBe('2026-01-07');
    expect(button('Save', f)!.disabled).toBe(true);
    expect(button('Skip', f)).toBeNull();
    await setInput(input, '2026-01-05');
    await click(button('Save', f));
    expect(f.querySelector('[data-row-day-refused]')!.getAttribute('data-row-day-refused')).toBe('overlaps-row-above');
    expect(a.answer).not.toHaveBeenCalled();
    await setInput(input, '2026-01-08');
    expect(f.querySelector('[data-row-day-refused]')).toBeNull();
    await click(button('Save', f));
    expect(a.answer).toHaveBeenCalledWith(q2.id, { action: 'confirm', time: Date.parse('2026-01-08T12:00:00Z') / 1000, timePrecision: 'day' }, expect.any(Number));
    expect(form()).toBeNull();
    // row 1 (dated): its confirm at once is off while she changes its day; Cancel brings it back
    await click(changeOf(r1));
    expect(form()!.querySelector<HTMLInputElement>('input')!.value).toBe('2026-01-05');
    expect(button('Confirm Row 1 at once (2 days)')).toBeNull();
    await setInput(form()!.querySelector<HTMLInputElement>('input')!, '2026-01-07');
    await click(button('Save', form()!));
    expect(form()!.querySelector('[data-row-day-refused="overlaps-row-below"]')!.textContent).toBe('With this day, the row would start on or after the first day of the row below. Check the day.');
    await click(button('Cancel', form()!));
    expect(form()).toBeNull();
    expect(button('Confirm Row 1 at once (2 days)')).not.toBeNull();
    expect(a.answer).toHaveBeenCalledTimes(1);
  });

  it('[C5b-2] not offered once a value of the row is saved or sent, after done, without askRowDays or actions', async () => {
    const { d1, items } = rows12();
    const [r1, r2] = rowIds(items);
    const saved = [...items, answer(d1, 'confirm', { candidateIds: ['d1'], written: [{ candidateId: 'd1', eventId: 'w1' }] })];
    await render(show(saved, actions()));
    expect(changeOf(r1)).toBeNull();
    expect(keptOf(r1)!.textContent).toBe('Row 1: its day is kept, values of the row are saved.');
    expect(changeOf(r2)).not.toBeNull();
    // D70: a value sent to her by the professional
    const sent = [...items, answer(d1, 'skip', { candidateIds: ['d1'] })];
    await render(show(sent, { ...actions(), handOver: { name: 'Ana', sent: new Set(['d1']) } }));
    expect(changeOf(r1)).toBeNull();
    expect(keptOf(r1)!.textContent).toBe('Row 1: its day is kept, values of the row were sent to Ana.');
    expect(changeOf(r2)).not.toBeNull();
    for (const extra of [{ status: 'done' }, { askRowDays: false }]) {
      await render(show(items, actions(), extra));
      expect(container.querySelector('[data-chart-row-change]'), JSON.stringify(extra)).toBeNull();
      expect(container.querySelector('[data-chart-row-day-kept]')).toBeNull();
    }
    await render(show(items, null));
    expect(container.querySelector('[data-chart-row-change]')).toBeNull();
  });

  it('[C5b-4] 0.78.1: a conversation without her answer items (a session draft, a list without her sent child): offered on a dated row, its day from its values', async () => {
    const { q1, items } = rows12();
    const noAnswers = items.filter((i: any) => i.kind !== 'answer');
    const [r1] = rowIds(noAnswers);
    const a = actions();
    await render(show(noAnswers, a));
    expect(changeOf(r1)).not.toBeNull();
    await click(changeOf(r1));
    expect(form()!.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('2026-01-05');
    await setInput(form()!.querySelector<HTMLInputElement>('input')!, '2025-12-01');
    await click(button('Save', form()!));
    expect(a.answer).toHaveBeenCalledWith(q1.id, { action: 'confirm', time: Date.parse('2025-12-01T12:00:00Z') / 1000, timePrecision: 'day' }, expect.any(Number));
  });

  it('[C5b-3] a row whose day no longer follows the row above: the day it would now take, offered, never sent without her tap', async () => {
    const [q1, q2, q3] = [rowQ(1), rowQ(2), rowQ(3)];
    // row 2 read on 7 to 8 January; she changed its day to 10 January (the contact has not placed it again yet); row 3 answered 9 January
    const items = [
      q1, from('d1', 1, 1, '2026-01-05'), from('d2', 1, 2, '2026-01-05'), dayAnswer(q1, '2026-01-05'),
      q2, from('e1', 2, 1, '2026-01-07'), from('e2', 2, 2, '2026-01-07'), dayAt(q2, '2026-01-07', 200), dayAt(q2, '2026-01-10', 250),
      q3, undated('u3', 3, 1), dayAt(q3, '2026-01-09', 210)
    ];
    const r3 = rowIds(items)[2];
    const a = actions();
    await render(show(items, a));
    expect(container.querySelector('[data-row-day-now="2026-01-12"]')!.textContent).toBe('The row above now ends on January 11, 2026: the marked box of Row 3 would be January 12, 2026.');
    expect(a.answer).not.toHaveBeenCalled();
    await click(changeOf(r3));
    const input = form()!.querySelector<HTMLInputElement>('input')!;
    expect(input.value).toBe('2026-01-09');
    await click(button('Use January 12, 2026', form()!));
    expect(input.value).toBe('2026-01-12');
    expect(button('Use January 12, 2026', form()!)).toBeNull();
    await click(button('Save', form()!));
    expect(a.answer).toHaveBeenCalledWith(q3.id, { action: 'confirm', time: Date.parse('2026-01-12T12:00:00Z') / 1000, timePrecision: 'day' }, expect.any(Number));
  });
});

describe('[F81] 0.81.0: a row\'s pre-filled day said by where it comes from (hds-lib 2.108.1)', () => {
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const show = (items: any[], a: any, extra: Record<string, any> = {}) => (
    <conv.ChartReview conversation={of(items)} actions={a} today='2026-11-30' sourceOf={sourceOf} lang='en' contactName='HDS Reader' askRowDays {...extra} />
  );
  const undated = (id: string, row: number, column: number, page = 1) => mucus(id, row, column, '4', { dated: false, page });
  const printedQ = (row: number, dayOfMonth: number, month: number, page = 1) => item('question', {
    code: 'which-row-date', context: { grid: { row, column: 1 }, anchor: anchor(row, 1, page), printedDate: { dayOfMonth, month } }
  });
  const ask = () => container.querySelector('[data-chart-row-ask]')!;
  /** Row 1 of page 1 dated 5 to 6 January */
  const row1 = () => {
    const q1 = rowQ(1);
    return [q1, mucus('d1', 1, 1, '4'), mucus('d2', 1, 2, '4'), dayAnswer(q1, '2026-01-05')];
  };

  it('[F81-1] rowDaySourceOf: the written date wins; the first day only for the first asked row of page 1, else the row above', () => {
    // page 1 has no row 1 asked: its row 2 is the first asked row; row 1 of page 2 is not
    const q2 = rowQ(2);
    const p2 = rowQ(1, 2);
    const c = of([q2, undated('u2', 2, 1), p2, undated('v1', 1, 1, 2)]);
    expect(conv.rowDaySourceOf(c, q2.id, '2026-01-05')).toEqual({ kind: 'first-day' });
    expect(conv.rowDaySourceOf(c, p2.id, '2026-01-05')).toEqual({ kind: 'after-row', row: 0 });
    expect(conv.rowDaySourceOf(c, q2.id, null)).toEqual({ kind: 'after-row', row: 1 });
    expect(cmcConversation.suggestedRowDays(c, { today: '2026-11-30', firstDay: '2026-01-05' })).toEqual({ [q2.id]: '2026-01-05' });
    const pq = printedQ(2, 9, 1);
    expect(conv.rowDaySourceOf(of([pq, undated('u2', 2, 1)]), pq.id, '2026-01-05')).toEqual({ kind: 'printed', printed: { dayOfMonth: 9, month: 1 } });
    // two attachments: page 1 of the one whose id sorts last comes before page 2 of the other
    const a1p2 = rowQ(1, 2);
    const a2p1 = item('question', { code: 'which-row-date', context: { grid: { row: 1, column: 1 }, anchor: { attachmentId: 'att2', page: 1, bbox: [2, 85, 2, 4] } } });
    const two = of([a1p2, undated('v1', 1, 1, 2), a2p1]);
    expect(conv.rowDaySourceOf(two, a2p1.id, '2026-01-05')).toEqual({ kind: 'first-day' });
    expect(conv.rowDaySourceOf(two, a1p2.id, '2026-01-05')).toEqual({ kind: 'after-row', row: 0 });
    expect(cmcConversation.suggestedRowDays(two, { today: '2026-11-30', firstDay: '2026-01-05' })).toEqual({ [a2p1.id]: '2026-01-05' });
    expect(conv.rowDaySourceOf(two, 'nope', '2026-01-05')).toBeNull();
  });

  it('[F81-2] askRowDays: the first asked row of page 1 says the first day; row 1 of page 2 its written date, day and month only', async () => {
    const q2 = rowQ(2);
    await render(show([q2, undated('u2', 2, 1)], actions(), { firstDay: '2026-01-05' }));
    expect(ask().querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('2026-01-05');
    expect(ask().querySelector('[data-row-day-suggested]')!.textContent).toBe('Suggested: the first day given for this chart. Check it against your chart and change it if needed.');

    const pq = printedQ(1, 9, 1, 2);
    await render(show([...row1(), pq, undated('v1', 1, 1, 2)], actions(), { firstDay: '2026-01-05' }));
    expect(ask().querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('2026-01-09');
    const s = ask().querySelector('[data-row-day-suggested]')!;
    expect(s.getAttribute('data-row-day-source')).toBe('printed');
    expect(s.textContent).toBe('Suggested: the date written in the marked box, January 9. Check it against your chart and change it if needed.');
    expect(s.textContent).not.toContain('2026');
    expect(ask().querySelector('[data-row-printed-date]')).toBeNull();

    // a written date with nothing to give it a year: not pre-filled, the date written still said
    const alone = printedQ(1, 9, 1);
    await render(show([alone, undated('u1', 1, 1)], actions()));
    expect(ask().querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('');
    expect(ask().querySelector('[data-row-day-suggested]')).toBeNull();
    expect(ask().querySelector('[data-row-printed-date]')!.textContent).toBe('Written in the marked box: January 9.');
  });

  it('[F81-3] an answered row with a written date: the day it would now take, said by that date', async () => {
    const q2 = printedQ(2, 9, 1);
    await render(show([...row1(), q2, undated('u2', 2, 1), dayAnswer(q2, '2026-01-10')], actions()));
    expect(container.querySelector('[data-row-day-now="2026-01-09"]')!.textContent).toBe('With the date written in its marked box, January 9, the marked box of Row 2 would be January 9, 2026.');
  });

  it('[F81-4] QuestionCard: a day pre-filled from the written date says so once; row 1 says the first day', async () => {
    const qv = (cv: any, q: any) => cv.questions.find((x: any) => x.item.id === q.id);
    const q2 = printedQ(2, 9, 1);
    const c = of([...row1(), q2, undated('u2', 2, 1)]);
    await render(<conv.QuestionCard question={qv(c, q2)} contactName='HDS Reader' onAnswer={vi.fn()} conversation={c} locale='en' suggestedDay={conv.suggestedRowDay(c, qv(c, q2), '2026-11-30')} />);
    expect(container.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe('2026-01-09');
    expect(container.querySelector('[data-row-day-suggested]')!.textContent).toBe('Suggested: the date written in the marked box, January 9. Check it against your chart and change it if needed.');
    expect(container.querySelector('[data-row-printed-date]')).toBeNull();

    const q1 = rowQ(1);
    const c1 = of([q1, undated('u1', 1, 1)]);
    await render(<conv.QuestionCard question={qv(c1, q1)} contactName='HDS Reader' onAnswer={vi.fn()} conversation={c1} locale='en' suggestedDay={conv.suggestedRowDay(c1, qv(c1, q1), '2026-11-30', '2026-01-05')} />);
    expect(container.querySelector('[data-row-day-suggested]')!.textContent).toBe('Suggested: the first day given for this chart. Check it against your chart and change it if needed.');
  });
});

describe('[HOST] boxAt (0.76.0, D80): the box at a point of the host\'s picture', () => {
  it('[HOST-5] a hit, a miss, another page or attachment; the smallest box wins; a box with no bbox is never hit', () => {
    const q1 = rowQ(1);
    const draft = conv.chartDraftOf(of([q1, dayAnswer(q1, '2026-01-05'), mucus('a3', 1, 3, '4'), notRead('n6', 1, 6)]));
    const row = draft.rows[0].id;
    expect(conv.boxAt(draft, { page: 1, x: 7, y: 86 })).toEqual({ cycleId: row, day: 3 });
    expect(conv.boxAt(draft, { attachmentId: 'att1', page: 1, x: 13, y: 88 })).toEqual({ cycleId: row, day: 6 });
    expect(conv.boxAt(draft, { page: 1, x: 50, y: 50 })).toBeNull();
    expect(conv.boxAt(draft, { page: 2, x: 7, y: 86 })).toBeNull();
    expect(conv.boxAt(draft, { attachmentId: 'att2', page: 1, x: 7, y: 86 })).toBeNull();
    const ref = (bbox?: [number, number, number, number]) => ({ candidateIds: [], notReadIds: [], attachmentId: null, anchor: { page: 1, ...(bbox ? { bbox } : {}) } });
    const made = { rows: [], days: new Map([['r', new Map([[1, ref([0, 0, 50, 50])], [2, ref([10, 10, 5, 5])], [3, ref()]])]]) } as any;
    expect(conv.boxAt(made, { page: 1, x: 12, y: 12 })).toEqual({ cycleId: 'r', day: 2 });
    expect(conv.boxAt(made, { page: 1, x: 40, y: 40 })).toEqual({ cycleId: 'r', day: 1 });
  });
});

describe('[CHART-I] the box\'s I, intercourse (0.92.0, data-model 4.86.0, plan 128 D118)', () => {
  const SEX = 'fertility-sexual-activity';
  const SEX_TYPE = 'reproductive-sexuality/detailed';
  const sex = (id: string, row: number, column: number, opts: { dated?: boolean } = {}) => value(id, row, column, {
    itemKey: SEX, type: SEX_TYPE, content: 'unspecified', ...(opts.dated === false ? {} : { time: timeOf(column) })
  }, { printedValue: 'I', status: 'check' });
  const herSex = (id: string, day: number) => ({ id, streamIds: [SEX], type: SEX_TYPE, content: 'condom', time: timeOf(day) });
  const herCode = (id: string, day: number, code: string) => ({ id, streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent(code), time: timeOf(day) });
  const dayOf = (e: any) => new Date(e.time * 1000).toISOString().slice(0, 10);
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const dated = () => { const q = rowQ(1); return [q, dayAnswer(q, '2026-01-05')]; };
  const review = (a: any, items: any[], recorded: any[] = [], extra: Record<string, any> = {}) => (
    <conv.ChartReview conversation={of(items)} actions={a} recorded={recorded} dayOf={dayOf} today='2026-02-01' sourceOf={sourceOf} lang='en' {...extra} />
  );
  const iPart = () => detail()!.querySelector('[data-chart-intercourse]');

  it('[CHI1] chartDraftOf: the I is one more candidate of its box, a record on its stream; undated before the row\'s day', () => {
    expect(conv.INTERCOURSE_ITEM_KEY).toBe(SEX);
    const d = conv.chartDraftOf(of([...dated(), mucus('m1', 1, 1, '4'), sex('i1', 1, 1)]));
    expect(d.rows[0].days[0].ref).toMatchObject({ candidateIds: ['m1', 'i1'], stampIds: [], askIds: [] });
    expect(d.rows[0].days[0].events[1]).toEqual({ id: 'i1', streamIds: [SEX], type: SEX_TYPE, content: 'unspecified', time: timeOf(1) });
    const early = conv.chartDraftOf(of([rowQ(1), mucus('m1', 1, 1, '4', { dated: false }), sex('i1', 1, 1, { dated: false })]));
    expect(early.rows[0].startDate).toBeUndefined();
    expect(early.rows[0].days[0].ref.candidateIds).toEqual(['m1', 'i1']);
  });

  it('[CHI2] a day with nothing recorded: the I drawn; Confirm, Change and the row\'s confirm cover it; "Remove the I" skips it alone', async () => {
    const items = [...dated(), mucus('m1', 1, 1, '4'), sex('i1', 1, 1), mucus('m2', 1, 2, '2'), sex('i2', 1, 2)];
    const a = actions();
    await render(review(a, items));
    expect(container.querySelector('td .hdsfc-intercourse')).not.toBeNull();
    await click(dayButton(0, 1));
    expect(iPart()).toBeNull();
    expect(buttons(detail()!).filter((b) => b.textContent === 'Change').map((b) => b.getAttribute('aria-label'))).toEqual(['Change Row 1, box 1: 4', 'Change Row 1, box 1: I']);
    await click(button('Confirm', detail()!));
    expect(a.confirm).toHaveBeenCalledWith(['m1', 'i1'], expect.any(Number));

    const b = actions();
    await render(review(b, items));
    await click(dayButton(0, 1));
    await click(button('Remove the I', detail()!));
    expect(b.dismiss).toHaveBeenCalledWith(['i1'], 'skip', expect.any(Number));

    const c = actions();
    await render(review(c, items));
    await click(dayButton(0, 1));
    await click(button('Not on my chart', detail()!));
    expect(c.dismiss).toHaveBeenCalledWith(['m1', 'i1'], 'skip', expect.any(Number));

    const r = actions();
    await render(review(r, items));
    await click(container.querySelector('[data-chart-row-confirm]'));
    await click(button('Confirm the 2 days of Row 1'));
    expect(r.confirm).toHaveBeenCalledWith(['m1', 'i1', 'm2', 'i2'], expect.any(Number));
  });

  it('[CHI3] the same as hers: "Already in my record" covers the codes only; the I has its own Confirm, Change, Remove', async () => {
    const items = [...dated(), mucus('m1', 1, 1, '4'), sex('i1', 1, 1)];
    const recorded = [herCode('r1', 1, '4')];
    const a = actions();
    await render(review(a, items, recorded));
    expect(container.querySelector('td[data-relation="same"]')).not.toBeNull();
    await click(dayButton(0, 1));
    expect(button('Confirm', detail()!)).toBeNull();
    expect(iPart()!.textContent).toContain('The chart shows an I (intercourse) in this box.');
    expect(buttons(iPart()!).find((b) => b.textContent === 'Change')!.getAttribute('aria-label')).toBe('Change Row 1, box 1: I');
    await click(button('Already in my record', detail()!));
    expect(a.dismiss).toHaveBeenCalledWith(['m1'], 'duplicate', expect.any(Number));

    const b = actions();
    await render(review(b, items, recorded));
    await click(dayButton(0, 1));
    await click(button('Confirm the I', detail()!));
    expect(b.confirm).toHaveBeenCalledWith(['i1'], expect.any(Number));

    const c = actions();
    await render(review(c, items, recorded));
    await click(dayButton(0, 1));
    await click(button('Remove the I', detail()!));
    expect(c.dismiss).toHaveBeenCalledWith(['i1'], 'skip', expect.any(Number));

    // the codes answered, the I still open: the day is still one to check
    const later = [...items, answer(items[2], 'duplicate', { candidateIds: ['m1'] })];
    await render(review(actions(), later, recorded));
    await click(dayButton(0, 1));
    expect(button('Already in my record', detail()!)).toBeNull();
    expect(button('Confirm the I', detail()!)).not.toBeNull();
  });

  it('[CHI4] recorded otherwise, her I with it: Keep mine and Replace leave the I out, Replace removes only hers that are not an I; the I is already in her record', async () => {
    const items = [...dated(), mucus('m1', 1, 1, '4'), sex('i1', 1, 1)];
    const recorded = [herCode('r1', 1, '8C'), herSex('s1', 1)];
    const a = actions();
    await render(review(a, items, recorded));
    await click(dayButton(0, 1));
    expect(detail()!.textContent).toContain('You recorded this day otherwise.');
    expect(button('Confirm the I', detail()!)).toBeNull();
    await click(button('Already in my record', iPart()!));
    expect(a.dismiss).toHaveBeenCalledWith(['i1'], 'duplicate', expect.any(Number));

    const b = actions();
    await render(review(b, items, recorded));
    await click(dayButton(0, 1));
    await click(button('Keep mine'));
    expect(b.dismiss).toHaveBeenCalledWith(['m1'], 'duplicate', expect.any(Number));

    const c = actions();
    const onReplace = vi.fn(async (..._a: any[]) => true);
    await render(review(c, items, recorded, { onReplace }));
    await click(dayButton(0, 1));
    await click(button('Replace with the chart’s'));
    expect(iPart()).toBeNull();
    await click(button('Yes, remove mine'));
    expect(c.confirm).toHaveBeenCalledWith(['m1'], expect.any(Number));
    expect(onReplace).toHaveBeenCalledWith({ candidateIds: ['m1'], recordedEvents: [recorded[0]] });
  });

  it('[CHI5] a day she recorded only an I on: answered as a day with nothing recorded, the I already in her record; not in the row\'s confirm', async () => {
    const items = [...dated(), mucus('m1', 1, 1, '4'), sex('i1', 1, 1)];
    const recorded = [herSex('s1', 1)];
    const a = actions();
    await render(review(a, items, recorded));
    expect(container.querySelector('td[data-relation]')).toBeNull();
    expect(container.querySelector('[data-chart-row-confirm]')).toBeNull();
    await click(dayButton(0, 1));
    expect(button('Remove the I', detail()!)).toBeNull();
    expect(buttons(detail()!).filter((b) => b.textContent === 'Change')).toHaveLength(1);
    await click(button('Confirm', detail()!));
    expect(a.confirm).toHaveBeenCalledWith(['m1'], expect.any(Number));

    const b = actions();
    await render(review(b, items, recorded));
    await click(dayButton(0, 1));
    await click(button('Already in my record', iPart()!));
    expect(b.dismiss).toHaveBeenCalledWith(['i1'], 'duplicate', expect.any(Number));
  });
});

describe('[CHART-27] B-2026-12-14-27 (design Fable D64): a day two rows of the paper chart share, each with its own box', () => {
  // row 1 from 5 January, boxes 1-6; row 2 from 9 January, boxes 1-2: 10 January is row 1's box 6 and row 2's box 2
  const row2 = (id: string, column: number, code: string) => value(id, 2, column, { itemKey: 'body-vulva-mucus-inspect', type: MUCUS, content: mucusContent(code), time: timeOf(4 + column) }, { printedValue: code });
  const saved = (id: string, day: number, code: string, row: number, column: number) => ({
    id, streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent(code), time: timeOf(day),
    clientData: { hdsSourceAnchor: { eventId: DOC, attachmentId: 'att1', page: 1, bbox: [1, 2, 3, 4] }, hdsSourceGrid: { row, column } }
  });
  const dayOf = (e: any) => new Date(e.time * 1000).toISOString().slice(0, 10);
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  function chart () {
    const a6 = mucus('a6', 1, 6, '8C');
    return [
      mucus('a1', 1, 1, '4'), mucus('a2', 1, 2, '4'), mucus('a3', 1, 3, '4'), mucus('a4', 1, 4, '4'), mucus('a5', 1, 5, '4'), a6,
      answer(a6, 'confirm', { candidateIds: ['a6'], written: [{ candidateId: 'a6', eventId: 'w6' }] }),
      row2('b1', 1, '4'), row2('b2', 2, '10KL')
    ];
  }
  // the chart reads `box` from hds-feminine-cycle-ui 0.26.0 on: the drawing is checked only with it
  const readsBox = (() => {
    const at = Date.parse('2026-01-01T12:00:00Z') / 1000;
    const e = { time: at, streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('4'), clientData: { hdsSourceAnchor: { eventId: 'd', attachmentId: 'a', page: 1 }, hdsSourceGrid: { row: 1, column: 1 } } };
    const box = (row: number) => ({ eventId: 'd', attachmentId: 'a', page: 1, row });
    const m = cycleUi.buildCycleChart([e], cycleUi.registry.get('creighton')!, { dayOf, today: '2026-02-01', draftRows: [{ id: '1', startDate: '2026-01-01', box: box(1), days: [] }, { id: '2', startDate: '2026-01-01', box: box(2), days: [] }] as any });
    return (m.cycles[1].days[0] as any).otherRows != null;
  })();

  it('[C27-1] chartDraftOf: each row carries its place on the paper, the conversation\'s document, when its attachment and page are known', () => {
    const rows = conv.chartDraftOf(of([...chart(), mucus('p1', 1, 3, '6C', { page: 2 })])).rows;
    expect(rows.map((r) => r.box)).toEqual([
      { eventId: DOC, attachmentId: 'att1', page: 1, row: 1 },
      { eventId: DOC, attachmentId: 'att1', page: 1, row: 2 },
      { eventId: DOC, attachmentId: 'att1', page: 2, row: 1 }
    ]);
    expect(rows.map((r) => r.startDate)).toEqual(['2026-01-05', '2026-01-09', '2026-01-05']);
    // no attachment named: no box, the row compared as before
    const bare = mucus('x1', 1, 1, '4');
    delete bare.content.anchor.attachmentId;
    expect(conv.chartDraftOf(of([bare])).rows[0]).not.toHaveProperty('box');
  });

  it.skipIf(!readsBox)('[C27-2] row 1\'s box saved: row 2\'s day is its own draft to check, row 1\'s box under it, never "recorded otherwise"', async () => {
    const a = actions();
    await render(<conv.ChartReview conversation={of(chart())} actions={a} recorded={[saved('w6', 6, '8C', 1, 6)]} dayOf={dayOf} today='2026-02-01' sourceOf={sourceOf} lang='en' />);
    // row 1's box 6: the same as her saved value
    expect(container.querySelectorAll('td[data-relation="same"]')).toHaveLength(1);
    expect(container.querySelector('td[data-relation="differs"]')).toBeNull();
    // row 2's box 2: its draft drawn (the path that dropped `relation` on a day written from this chart is not taken)
    const cell = dayButton(1, 2)!.closest('td')!;
    expect(cell.getAttribute('data-draft')).toBe('draft');
    expect(cell.querySelector('.hdsfc-other-row')).not.toBeNull();
    expect(cell.querySelector('.hdsfc-sr')!.textContent).toBe('Day 2, January 10, 2026: draft 10KL, not saved; also on Row 1, from January 5, 2026: 8C');
    expect(container.textContent).not.toContain('≠');
    await click(dayButton(1, 2));
    expect(detail()!.textContent).not.toContain('You recorded this day otherwise.');
    expect(button('Keep mine', detail()!)).toBeNull();
    await click(button('Confirm', detail()!));
    expect(a.confirm).toHaveBeenCalledWith(['b2'], expect.any(Number));
  });

  it.skipIf(!readsBox)('[C27-3] both boxes saved, different codes: each row the same as its own box, the other under it', async () => {
    const base = chart();
    const items = [...base, answer(base[8], 'confirm', { candidateIds: ['b2'], written: [{ candidateId: 'b2', eventId: 'w2' }] })];
    await render(<conv.ChartReview conversation={of(items)} actions={actions()} recorded={[saved('w6', 6, '8C', 1, 6), saved('w2', 6, '10KL', 2, 2)]} dayOf={dayOf} today='2026-02-01' sourceOf={sourceOf} lang='en' />);
    expect(container.querySelectorAll('td[data-relation="same"]')).toHaveLength(2);
    expect(container.querySelectorAll('td .hdsfc-other-row')).toHaveLength(2);
    expect(container.querySelector('td[data-relation="differs"]')).toBeNull();
  });

  it.skipIf(!readsBox)('[C27-4] her record of that day made elsewhere (no anchor) is still "recorded otherwise"', async () => {
    const elsewhere = { id: 'h1', streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: mucusContent('2'), time: timeOf(6) };
    await render(<conv.ChartReview conversation={of(chart())} actions={actions()} recorded={[saved('w6', 6, '8C', 1, 6), elsewhere]} dayOf={dayOf} today='2026-02-01' sourceOf={sourceOf} lang='en' />);
    await click(dayButton(1, 2));
    expect(detail()!.textContent).toContain('You recorded this day otherwise.');
  });
});

describe('[NV] 0.96.0 (data-model 4.93.0, B-2026-12-15-11): a box outside the photo, reason not-visible', () => {
  const E = ['hds-reader'];
  const ready = { status: 'awaiting-answers' };
  const ROW = 'att1:1:1';
  function notVisible (id: string, row: number, column: number) {
    return item('proposed-value', { candidateId: id, grid: { row, column }, anchor: { attachmentId: 'att1', page: 1 }, printed: { label: String(column) }, status: 'unmapped', reason: 'not-visible', extraction: EXTRACTION });
  }
  function chart (extra: any[] = []) {
    const q1 = rowQ(1);
    return [
      q1, dayAnswer(q1, '2026-01-05'),
      bleeding('a1', 1, 1, 0.35), bleeding('a2', 1, 2, 0.35), bleeding('a3', 1, 3, 0.35),
      notVisible('nv4', 1, 4), notVisible('nv5', 1, 5),
      ...extra
    ];
  }
  const sourceOf = () => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any;
  const review = (a: any, extra: Record<string, any> = {}, items = chart()) => (
    <conv.ChartReview conversation={of(items)} actions={a} recorded={[]} dayOf={() => null} today='2026-02-01' sourceOf={sourceOf} lang='en' {...extra} />
  );
  const labels = () => import('../src/conversation/labels');

  it('[NV-1] chartDraftOf: its day is not-visible, in notVisibleIds only; once skipped it is no longer drawn, but the row goes on to it (0.100.0)', () => {
    const draft = conv.chartDraftOf(of(chart()));
    const days = draft.rows[0].days;
    expect(days.map((d) => [d.day, d.state])).toEqual([[1, 'draft'], [2, 'draft'], [3, 'draft'], [4, 'not-visible'], [5, 'not-visible']]);
    expect(draft.days.get(ROW)!.get(4)).toMatchObject({ candidateIds: [], notReadIds: [], askIds: [], stampIds: [], notVisibleIds: ['nv4'] });
    expect(draft.rows[0].startDate).toBe('2026-01-05');
    const base = chart();
    const skipped = conv.chartDraftOf(of([...base, answer(base[6], 'skip', { candidateIds: ['nv5'] })]));
    expect(skipped.rows[0].days.map((d) => d.day)).toEqual([1, 2, 3, 4]);
    // B-2026-12-18-8: the row keeps its length, so the day she skipped stays drawn ("Nothing recorded")
    expect(skipped.rows[0].length).toBe(5);
    expect(skipped.rows[0].startDate).toBe('2026-01-05');
  });

  it('[NV-7] B-2026-12-18-8: both answered (entered, skipped), the row keeps its length, never past the day before the next row', () => {
    const base = chart();
    const both = [...base, answer(base[5], 'skip', { candidateIds: ['nv4'], basis: 'handed-over-corrected' }), answer(base[6], 'skip', { candidateIds: ['nv5'] })];
    const draft = conv.chartDraftOf(of(both));
    expect(draft.rows[0].days.map((d) => d.day)).toEqual([1, 2, 3]);
    expect(draft.rows[0].length).toBe(5);
    expect(draft.days.get(ROW)!.get(4)).toBeUndefined();
    // row 2 starts 2026-01-08 (row 1's day 4): row 1 ends on day 3, its answered boxes 4 and 5 lie on row 2's days
    const q2 = rowQ(2);
    const next = conv.chartDraftOf(of([...both, q2, dayAnswer(q2, '2026-01-08'), notVisible('m1', 2, 1)]));
    expect(next.rows.map((r) => r.startDate)).toEqual(['2026-01-05', '2026-01-08']);
    expect(next.rows[0].length).toBeUndefined();
    expect(next.rows[0].days.map((d) => d.day)).toEqual([1, 2, 3]);
  });

  it('[NV-8] B-2026-12-21-4: entered and sent (hds-lib sentEntries), its day is drawn with what was sent, openable', async () => {
    const base = chart();
    const items = [...base, answer(base[5], 'skip', { candidateIds: ['nv4'], basis: 'handed-over-corrected' })];
    const add = { id: 'corr-4', streamIds: ['corr-x'], time: timeOf(4), content: { kind: 'add', itemKey: 'body-vulva-bleeding', corrected: { type: 'ratio/proportion', content: 0.5 } } };
    const entered = new Map([['nv4', [add]]]);
    const draft = conv.chartDraftOf(of(items), { entered });
    const day4 = draft.rows[0].days.find((d) => d.day === 4)!;
    expect(day4.state).toBe('draft');
    expect(day4.events).toEqual([expect.objectContaining({ id: 'corr-4', type: 'ratio/proportion', content: 0.5, time: timeOf(4) })]);
    expect(draft.days.get(ROW)!.get(4)).toMatchObject({ candidateIds: ['nv4'], notVisibleIds: [] });
    // without it, as 0.100.0: no day 4, the row still goes on to it
    expect(conv.chartDraftOf(of(items)).rows[0].days.map((d) => d.day)).toEqual([1, 2, 3, 5]);
    // in the chart, through handOver: day 4 shows what was sent, as any day sent (no longer hatched, nothing to do)
    await render(review({ ...actions(), handOver: { name: 'Ana', sent: new Set(['nv4']), entered } }, {}, items));
    const cells = [...container.querySelectorAll('.hdsfc-cycle')[0].querySelectorAll('td')];
    expect(cells[3].getAttribute('data-draft')).toBe('draft');
    expect(cells[3].textContent).toContain('Day 4');
    expect(container.querySelectorAll('td[data-draft="not-visible"]')).toHaveLength(1);
  });

  it('[NV-2] the chart: the day shows "Not visible on the photo", a button (0.99.0) but no day to check; the row confirm leaves it out', async () => {
    const a = actions();
    await render(review(a));
    const cells = container.querySelectorAll('td[data-draft="not-visible"]');
    expect(cells).toHaveLength(2);
    expect(cells[0].textContent).toContain('Not visible on the photo');
    expect(cells[0].querySelector('button.hdsfc-act')).not.toBeNull();
    expect(dayButton(0, 4)).not.toBeNull();
    expect(dayButton(0, 3)).not.toBeNull();
    expect(container.querySelector('.hdsfc-next')!.textContent).toBe('Next to check (3 left)');
    await click(container.querySelector('[data-chart-row-confirm]'));
    await click(container.querySelector('[data-chart-row-check] button'));
    expect(a.confirm).toHaveBeenCalledWith(['a1', 'a2', 'a3'], expect.any(Number));
  });

  it('[NV-3] its day selected by the host: said not visible, no Confirm or Change; Enter this day or Skip only', async () => {
    const a = actions();
    const onEnterDay = vi.fn();
    const onSelect = vi.fn();
    await render(review(a, { onEnterDay, onSelect, selected: { cycleId: ROW, day: 4 } }));
    const d = detail()!;
    expect(d.querySelector('[data-chart-not-visible]')!.textContent).toBe('Row 1, box 4: not visible on the photo');
    expect(d.textContent).toContain('This box is outside the photo: nothing was read for this day. If you wrote something there, enter it yourself.');
    expect(button('Confirm', d)).toBeNull();
    expect(button('Change', d)).toBeNull();
    expect(button('Not on my chart', d)).toBeNull();
    await click(button('Enter this day', d));
    expect(onEnterDay).toHaveBeenCalledWith({ date: '2026-01-08', candidateIds: ['nv4'] });
    await click(button('Skip', d));
    expect(a.dismiss).toHaveBeenCalledWith(['nv4'], 'skip', expect.any(Number));
    expect(a.confirm).not.toHaveBeenCalled();
  });

  it('[NV-6] B-2026-12-18-7: a click on its day in the chart opens Enter this day or Skip; Next goes past it', async () => {
    const a = actions();
    const onEnterDay = vi.fn();
    const onSelect = vi.fn();
    await render(review(a, { onEnterDay, onSelect }));
    await click(dayButton(0, 4));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ cycleId: ROW, day: 4, notVisibleIds: ['nv4'] }));
    const d = detail()!;
    expect(d.querySelector('[data-chart-not-visible]')!.textContent).toBe('Row 1, box 4: not visible on the photo');
    expect(buttons(d.querySelector('[data-chart-not-visible-answers]')!).map((b) => b.textContent?.trim())).toEqual(['Enter this day', 'Skip']);
    expect(button('Confirm', d)).toBeNull();
    await click(button('Enter this day', d));
    expect(onEnterDay).toHaveBeenCalledWith({ date: '2026-01-08', candidateIds: ['nv4'] });
    await click(button('Skip', d));
    expect(a.dismiss).toHaveBeenCalledWith(['nv4'], 'skip', expect.any(Number));
    // never a day to check: "Next to check" from day 1 goes to day 2, never to 4 or 5
    await click(dayButton(0, 1));
    await click(container.querySelector('.hdsfc-next'));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ day: 2 }));
  });

  it('[NV-4] in no count and no step: not a value, not "not read", not kept aside; said on its own line', async () => {
    const c = of(chart());
    const p = conv.conversationProgress(c, E, ready);
    expect(p.values).toBe(3);
    expect(p.keptAside).toBe(0);
    const l = await labels();
    expect(l.notReadText(c)).toBeNull();
    expect(l.notVisibleText(c)).toBe('2 boxes are not visible on the photo.');
    expect(l.pictureText(c)).toMatch(/^3 results read/);
    const one = of(chart().filter((i) => i.content.candidateId !== 'nv5'));
    expect(l.notVisibleText(one)).toBe('1 box is not visible on the photo.');
    expect(l.reasonText('not-visible')).toContain('This box is outside the photo');
    // a box outside the photo alone: no step, not even the summary (a not-read would be kept aside there)
    const q1 = rowQ(1);
    const alone = of([q1, dayAnswer(q1, '2026-01-05'), notVisible('nv4', 1, 4)]);
    expect(conv.nextStep(alone, E, ready)).toBeNull();
    expect(conv.conversationProgress(alone, E, ready)).toMatchObject({ values: 0, keptAside: 0 });
    const q2 = rowQ(1);
    const unread = of([q2, dayAnswer(q2, '2026-01-05'), notRead('n4', 1, 4)]);
    expect(conv.nextStep(unread, E, ready)?.kind).toBe('summary');
    expect(conv.rowBlock(alone, alone.proposedValues[0], E, ready)).toBe('status');
  });

  it('[NV-5] DocumentConversationCard: its line says why, Skip only (no Review, Confirm or Ask for it), the count line', async () => {
    const a = actions();
    const status = { hds: { kind: 'task-status', status: 'awaiting-answers' } } as any;
    await render(<conv.DocumentConversationCard conversation={of(chart())} status={status} engines={E} title='Chart' contactName='HDS Reader' sourceOf={() => null} actions={a} />);
    expect(container.querySelector('[data-not-visible-count]')!.textContent).toBe('2 boxes are not visible on the photo.');
    const li = container.querySelector('[data-candidate="nv4"]')!;
    expect(li.textContent).toContain('This box is outside the photo');
    expect(buttons(li).map((b) => b.textContent?.trim())).toEqual(['Skip']);
    await click(button('Skip', li));
    expect(a.dismiss).toHaveBeenCalledWith(['nv4'], 'skip', expect.any(Number));
  });
});
