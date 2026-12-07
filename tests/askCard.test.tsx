// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * 0.87.0, data-model 4.77.0 (plan 128 D110): a box the chart marks unsure (`status: ask`, `reason: marked-unsure`) is asked
 * on its own card, never in a row's, a day's or a batch's confirm. hds-lib's real `conversationOf`, `askBoxOf` and
 * `isUndatedGridValue`; R9 faked as far as the fixtures need it.
 */
const ITEMS: Record<string, any> = {
  'body-vulva-mucus-inspect': { key: 'body-vulva-mucus-inspect', data: { type: 'convertible', label: { en: 'Cervical fluid' }, streamId: 'body-vulva-mucus-inspect' } },
  'body-vulva-bleeding': { key: 'body-vulva-bleeding', data: { type: 'number', label: { en: 'Bleeding' }, streamId: 'body-vulva-bleeding', eventType: 'ratio/proportion' } }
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
      checkValueProposal: (p: any) => (p?.itemKey in ITEMS && typeof p.content === 'number' ? null : 'invalid-content'),
      proposalRefusal: (pv: any, engines: string[], opts: { ask?: boolean } = {}) => {
        if (pv.state === 'replaced') return 'replaced';
        if (pv.state !== 'open' && pv.state !== 'skipped' && pv.state !== 'duplicate') return 'answered';
        const s = pv.item.content.status;
        if (s === 'ask' ? opts.ask !== true : !['clear', 'check'].includes(s)) return 'status';
        if (pv.item.content.proposal == null) return 'no-proposal';
        if (!engines.includes(pv.item.content.extraction?.engine)) return 'engine-not-vouched';
        return null;
      }
    }
  };
});
vi.mock('../src/components/HDSFormField', () => ({
  HDSFormField: ({ value, onChange }: any) => <input aria-label='the value' value={String(value ?? '')} onChange={(e) => onChange(Number(e.target.value))} />
}));

const { cmcConversation } = await import('hds-lib');
const conv = await import('../src/conversation/index');
const { CONVERSATION_TEXTS } = await import('../src/conversation/conversationTexts');

const DOC = 'chartdoc0001';
const ENGINES = ['hds-reader'];
const EXTRACTION = { engine: 'hds-reader', engineVersion: '1', kbVersion: '1', backend: 'vision' };
const MUCUS = 'vulva-mucus-inspect/9d-vector';
let seq = 0;
function item (kind: 'question' | 'proposed-value' | 'answer', content: Record<string, any>, at = 100) {
  seq += 1;
  return { id: `ev${seq}`, streamId: kind === 'answer' ? 'conv-bbbbbbbbbbbb' : 'conv-aaaaaaaaaaaa', direction: kind === 'answer' ? 'sent' : 'received', kind, about: DOC, time: at, created: at, modified: at, content: { kind, about: DOC, ...content } } as any;
}
const anchor = (row: number, column: number) => ({ attachmentId: 'att1', page: 1, bbox: [column * 2, 90 - row * 5, 2, 4] });
const timeOf = (day: number) => Date.parse('2026-01-05T12:00:00Z') / 1000 + (day - 1) * 86400;
const mucusContent = (code: string) => ({ vectors: {}, source: { key: 'creighton', sourceData: { mucus: code } } });
const ASK = { status: 'ask', reason: 'marked-unsure' };
function mucus (id: string, column: number, code: string, extra: Record<string, any> = {}, dated = true) {
  return item('proposed-value', {
    candidateId: id,
    grid: { row: 1, column },
    anchor: anchor(1, column),
    printed: { label: String(column), value: code },
    proposal: { clientData: { hdsTimePrecision: 'day' }, itemKey: 'body-vulva-mucus-inspect', type: MUCUS, content: mucusContent(code), ...(dated ? { time: timeOf(column) } : {}) },
    status: 'clear',
    extraction: EXTRACTION,
    ...extra
  });
}
const bleeding = (id: string, column: number, extra: Record<string, any> = {}) => item('proposed-value', {
  candidateId: id, grid: { row: 1, column }, anchor: anchor(1, column), printed: { label: String(column), value: 'H ?' },
  proposal: { clientData: { hdsTimePrecision: 'day' }, itemKey: 'body-vulva-bleeding', type: 'ratio/proportion', content: 0.8, time: timeOf(column) },
  status: 'clear', extraction: EXTRACTION, ...extra
});
/** An ask whose readings disagree: what was read, no proposal */
function disputed (id: string, column: number) {
  const v = mucus(id, column, 'L ? AD', ASK);
  delete v.content.proposal;
  return v;
}
const rowQ = () => item('question', { code: 'which-row-date', context: { grid: { row: 1, column: 1 }, anchor: anchor(1, 1) } });
const dayAnswer = (q: any, day: string) => item('answer', { inReplyTo: q.id, action: 'confirm', time: Date.parse(day + 'T12:00:00Z') / 1000, timePrecision: 'day' }, 200);
const of = (items: any[]) => cmcConversation.conversationOf(items, DOC);

let root: Root | null = null;
let container: HTMLDivElement;
beforeEach(() => { seq = 0; vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 }))); });
afterEach(() => { act(() => root?.unmount()); root = null; container?.remove(); vi.unstubAllGlobals(); });
async function render (ui: React.ReactElement) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(ui); });
}
const buttons = (within: ParentNode = container) => [...within.querySelectorAll('button')];
const button = (text: string, within: ParentNode = container) => buttons(within).find((b) => b.textContent?.trim() === text) ?? null;
async function click (el: Element | null) { expect(el, 'element to click').not.toBeNull(); await act(async () => { (el as HTMLElement).click(); }); }
const dayButton = (day: number) => [...container.querySelectorAll('.hdsfc-cycle')[0].querySelectorAll('button.hdsfc-act')]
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
const review = (items: any[], a: ReturnType<typeof actions> | null, extra: Record<string, any> = {}) => (
  <conv.ChartReview conversation={of(items)} actions={a} recorded={[]} dayOf={(e: any) => new Date(e.time * 1000).toISOString().slice(0, 10)} today='2026-02-01' sourceOf={() => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any} lang='en' {...extra} />
);

/** The step-0 chart (D110 step 0, adapted): box 1 marked unsure, boxes 2 and 3 read clearly, the row dated */
const chart = (over: any[] = []) => {
  const q = rowQ();
  return [q, dayAnswer(q, '2026-01-05'), mucus('k1', 1, '10WL ?', ASK), mucus('k2', 2, '4'), mucus('k3', 3, '6C'), ...over];
};

describe('[ASK] a box the chart marks unsure (0.87.0, data-model 4.77.0)', () => {
  it('[ASK1] chartDraftOf: an open ask is in askIds, never in candidateIds; drawn once she confirmed it', () => {
    const d = conv.chartDraftOf(of(chart()));
    const day1 = d.days.get(d.rows[0].id)!.get(1)!;
    expect(day1).toMatchObject({ candidateIds: [], notReadIds: [], askIds: ['k1'] });
    expect(d.rows[0].days.find((x: any) => x.day === 1)).toMatchObject({ state: 'unread', events: [] });
    expect(d.rows[0].days.find((x: any) => x.day === 2)!.ref).toMatchObject({ candidateIds: ['k2'], askIds: [] });
    const items = chart();
    const confirmed = [...items, item('answer', { inReplyTo: items[2].id, action: 'confirm', candidateIds: ['k1'], written: [{ candidateId: 'k1', eventId: 'w1' }] }, 300)];
    const after = conv.chartDraftOf(of(confirmed)).rows[0].days.find((x: any) => x.day === 1)!;
    expect(after.ref).toMatchObject({ candidateIds: ['k1'], askIds: [] });
  });

  it('[ASK2] step 0, now the right way: the row confirm leaves the ask box open; the day offers no Confirm or Change, its own card asks it', async () => {
    const a = actions();
    await render(review(chart(), a));
    await click(container.querySelector('[data-chart-row-confirm]'));
    await click(buttons(container.querySelector('[data-chart-row-check]')!)[0]);
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['k2', 'k3']]);
    a.confirm.mockClear();
    await click(dayButton(1));
    const d = detail()!;
    expect(button('Confirm', d)).toBeNull();
    expect(button('Change', d)).toBeNull();
    expect(d.querySelector('[data-ask-text]')!.textContent).toBe('This box reads 10WL ?. It is marked with a "?" on the chart. Is that right?');
    expect(d.querySelector('[data-ask-badge]')!.textContent).toBe('Marked "?"');
    await click(button('Yes, as read', d));
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['k1']]);
  });

  it('[ASK3] Not sure skips the box; Correct writes her value for that part (correct)', async () => {
    const a = actions();
    await render(review(chart([bleeding('b5', 5, ASK)]), a));
    await click(dayButton(5));
    await click(button('Correct', detail()!));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="the value"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0.5');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button('Save'));
    expect(a.correct).toHaveBeenCalledWith('b5', expect.objectContaining({ itemKey: 'body-vulva-bleeding', content: 0.5 }), expect.any(Number));
    await click(dayButton(1));
    await click(button('Not sure', detail()!));
    expect(a.dismiss.mock.calls.map((x) => [x[0], x[1]])).toEqual([[['k1'], 'skip']]);
  });

  it('[ASK4] a box of two parts: one card, one answer for its parts only', async () => {
    const a = actions();
    await render(review(chart([mucus('m6', 6, '10WL ?', ASK), bleeding('b6', 6, ASK)]), a));
    await click(dayButton(6));
    expect(detail()!.querySelectorAll('[data-ask-card]').length).toBe(1);
    await click(button('Yes, as read', detail()!));
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['m6', 'b6']]);
  });

  it('[ASK5] readings that disagree: no Yes; Enter this day opens her entry for the box, Not sure skips it', async () => {
    const a = actions();
    const onEnterDay = vi.fn();
    await render(review(chart([disputed('d4', 4)]), a, { onEnterDay }));
    await click(dayButton(4));
    const d = detail()!;
    expect(button('Yes, as read', d)).toBeNull();
    expect(button('Correct', d)).toBeNull();
    expect(d.querySelector('[data-ask-text]')!.textContent).toBe('This box is marked with a "?" on the chart. It may read L ? AD. Enter what it says.');
    await click(button('Enter this day', d));
    expect(onEnterDay).toHaveBeenCalledWith({ date: '2026-01-08', candidateIds: ['d4'] });
    await click(button('Not sure', detail()!));
    expect(a.dismiss.mock.calls.map((x) => x[0])).toEqual([['d4']]);
  });

  it('[ASK6] a row with no day yet: the ask is shown, never answered', async () => {
    const q = rowQ();
    const items = [q, mucus('u1', 1, '10WL ?', ASK, false), mucus('u2', 2, '4', {}, false)];
    const d = conv.chartDraftOf(of(items));
    expect(d.days.get(d.rows[0].id)!.get(1)).toMatchObject({ askIds: ['u1'], candidateIds: [] });
    await render(review(items, actions(), { selected: { cycleId: d.rows[0].id, day: 1 } }));
    const panel = detail()!;
    expect(panel.querySelector('[data-ask-card]')).not.toBeNull();
    expect(button('Yes, as read', panel)).toBeNull();
    expect(button('Not sure', panel)).toBeNull();
    // shown, not a box to check: the chart offers none
    expect(conv.nextStep(of(items), ENGINES, { status: 'awaiting-answers' })).toMatchObject({ kind: 'question' });
  });

  it('[ASK7] nextStep: the ask box is its own step, after the row\'s day, before the batch; never in it', () => {
    const q = rowQ();
    const items = [q, mucus('k1', 1, '10WL ?', ASK), bleeding('k2', 2), bleeding('k3', 3), bleeding('k4', 4)];
    expect(conv.nextStep(of(items), ENGINES, { status: 'awaiting-answers', batchMin: 2 })).toMatchObject({ kind: 'question', question: { code: 'which-row-date' } });
    const dated = [...items, dayAnswer(q, '2026-01-05')];
    const step: any = conv.nextStep(of(dated), ENGINES, { status: 'awaiting-answers', batchMin: 2 });
    expect(step.kind).toBe('ask');
    expect(step.values.map((p: any) => p.candidateId)).toEqual(['k1']);
    const later: any = conv.nextStep(of(dated), ENGINES, { status: 'awaiting-answers', batchMin: 2, deferred: ['k1'] });
    expect(later.kind).toBe('batch');
    expect(later.values.map((p: any) => p.candidateId)).toEqual(['k2', 'k3', 'k4']);
    expect(conv.batchCandidates(of(dated), ENGINES).map((p: any) => p.candidateId)).not.toContain('k1');
    // the whole document still reading, or her identity open: no ask step
    expect(conv.nextStep(of(dated), ENGINES, { status: 'reading' })).toBeNull();
  });

  it('[ASK8] the step bubble asks the box beside its crop; Yes confirms it alone', async () => {
    const a = actions();
    const c = of(chart());
    const step: any = conv.nextStep(c, ENGINES, { status: 'awaiting-answers' });
    expect(step.kind).toBe('ask');
    await render(<conv.ConversationStepBubble step={step} conversation={c} contactName='HDS Reader' title='Chart' sourceOf={() => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any} actions={a} />);
    expect(container.querySelector('[data-ask-text]')!.textContent).toContain('10WL ?');
    await click(button('Yes, as read'));
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['k1']]);
  });

  it('[ASK9] the conversation card: one card per box, no generic answers on its parts', async () => {
    const a = actions();
    const status = { hds: { kind: 'task-status', status: 'awaiting-answers' } } as any;
    await render(<conv.DocumentConversationCard conversation={of(chart([mucus('m6', 6, '10WL ?', ASK), bleeding('b6', 6, ASK)]))} status={status} engines={ENGINES} title='Chart' contactName='HDS Reader' sourceOf={() => null} actions={a} />);
    expect(container.querySelectorAll('[data-ask-card]').length).toBe(2);
    const box6 = container.querySelector('[data-ask-card="m6,b6"]')!;
    await click(button('Yes, as read', box6));
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['m6', 'b6']]);
    const k1 = container.querySelector('[data-candidate="k1"]')!;
    expect(button('Skip', k1)).toBeNull();
  });

  it('[ASK11] 0.87.1: an undated ask, her row date, the dated re-post beside it: the card answers once, the reading listed once', async () => {
    const q = rowQ();
    // first read: undated ask (box 1) and an undated plain value (box 2); her day; the contact proposes the row again on its day,
    // the undated candidates still there (kept until the work is done)
    const items = [
      q, mucus('u1', 1, '10WL ?', ASK, false), mucus('u2', 2, '4', {}, false),
      dayAnswer(q, '2026-01-05'),
      mucus('k1', 1, '10WL ?', ASK), mucus('k2', 2, '4')
    ];
    const c = of(items);
    expect([...conv.undatedTwinsOf(c)].sort()).toEqual(['u1', 'u2']);
    const d = conv.chartDraftOf(c);
    const days = d.days.get(d.rows[0].id)!;
    expect(days.get(1)).toMatchObject({ askIds: ['k1'], candidateIds: [] });
    expect(days.get(2)).toMatchObject({ candidateIds: ['k2'], askIds: [] });
    expect(d.rows[0].startDate).toBe('2026-01-05');
    const a = actions();
    await render(review(items, a, { selected: { cycleId: d.rows[0].id, day: 1 } }));
    const panel = detail()!;
    expect(panel.querySelectorAll('[data-ask-card]').length).toBe(1);
    expect(panel.querySelector('[data-ask-card]')!.getAttribute('data-ask-card')).toBe('k1');
    expect(panel.querySelector('[data-ask-card]')!.querySelectorAll('li').length).toBe(1);
    expect(panel.querySelector('[data-chart-undated]')).toBeNull();
    await click(button('Yes, as read', panel));
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['k1']]);
    // the chat's step and the card list: the dated one only, counted once
    const step: any = conv.nextStep(c, ENGINES, { status: 'awaiting-answers' });
    expect(step).toMatchObject({ kind: 'ask' });
    expect(step.values.map((p: any) => p.candidateId)).toEqual(['k1']);
    expect(conv.conversationProgress(c, ENGINES, { status: 'awaiting-answers' }).values).toBe(2);
    // AskCard given the twin too (a host passing hds-lib's askBoxOf as is): the dated one is asked
    const both = c.proposedValues.filter((p: any) => p.candidateId === 'u1' || p.candidateId === 'k1');
    await act(async () => { root!.render(<conv.AskCard asks={both} can writes onConfirm={a.confirm} onCorrect={a.correct} onSkip={a.dismiss} undatedNote={false} />); });
    expect(container.querySelector('[data-ask-card]')!.getAttribute('data-ask-card')).toBe('k1');
    expect(button('Yes, as read')).not.toBeNull();
  });

  it('[ASK12] 0.87.1: the conversation card lists the box once, its card answerable', async () => {
    const q = rowQ();
    const items = [q, mucus('u1', 1, '10WL ?', ASK, false), dayAnswer(q, '2026-01-05'), mucus('k1', 1, '10WL ?', ASK)];
    const status = { hds: { kind: 'task-status', status: 'awaiting-answers' } } as any;
    await render(<conv.DocumentConversationCard conversation={of(items)} status={status} engines={ENGINES} title='Chart' contactName='HDS Reader' sourceOf={() => null} actions={actions()} />);
    expect(container.querySelector('[data-candidate="u1"]')).toBeNull();
    expect(container.querySelectorAll('[data-ask-card]').length).toBe(1);
    expect(button('Yes, as read')).not.toBeNull();
  });

  it('[ASK10] the texts in every locale the lib ships', () => {
    for (const key of ['ask.marked-unsure', 'ask.marked-unsure.noProposal', 'ask.unknown', 'ask.confirm', 'ask.skip', 'reason.marked-unsure']) {
      for (const l of ['en', 'fr', 'es', 'it', 'pt-BR']) expect((CONVERSATION_TEXTS as any)[key][l], key + ' ' + l).toBeTruthy();
    }
    expect(conv.reasonText('marked-unsure')).toBe('Marked "?"');
  });
});
