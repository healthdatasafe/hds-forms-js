// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * 0.88.0, data-model 4.78.0 (plan 128 D97, D111): a box's stamp a contact proposes (`fertility-cycles-chart-stamp`, status
 * `check`), and a box whose stamp and writing differ (`ask`, `stamp-differs`). Her app never confirms a stamp it does not
 * show: every confirm or correct that covers one passes it in `stampsShown`, and no confirm of the codes names one.
 * hds-lib's real `conversationOf`, `askBoxOf`; R9 faked as far as the fixtures need it.
 */
const STAMP_ITEM = 'fertility-cycles-chart-stamp';
const ITEMS: Record<string, any> = {
  'body-vulva-mucus-inspect': { key: 'body-vulva-mucus-inspect', data: { type: 'convertible', label: { en: 'Cervical fluid' }, streamId: 'body-vulva-mucus-inspect' } },
  [STAMP_ITEM]: { key: STAMP_ITEM, data: { type: 'imported', label: { en: 'Chart stamp' }, streamId: STAMP_ITEM } }
};

vi.mock('hds-lib', async (importOriginal) => {
  const real: any = await importOriginal();
  return {
    ...real,
    localizeText: (t: any) => (typeof t === 'string' ? t : (t?.en ?? '')),
    getHDSModel: () => ({ itemsDefs: { forKey: (k: string) => ITEMS[k] ?? null } }),
    eventToShortText: (e: any) => `${typeof e.content === 'object' ? e.content?.source?.sourceData?.mucus ?? e.content?.stamp : e.content}`,
    cmcConversation: {
      ...real.cmcConversation,
      checkValueProposal: (p: any) => (p?.itemKey in ITEMS ? null : 'invalid-content'),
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

const { cmcConversation } = await import('hds-lib');
const conv = await import('../src/conversation/index');
const { CONVERSATION_TEXTS } = await import('../src/conversation/conversationTexts');

const DOC = 'chartdoc0001';
const EXTRACTION = { engine: 'hds-reader', engineVersion: '1', kbVersion: '1', backend: 'vision' };
const MUCUS = 'vulva-mucus-inspect/9d-vector';
let seq = 0;
function item (kind: 'question' | 'proposed-value' | 'answer', content: Record<string, any>, at = 100) {
  seq += 1;
  return { id: `ev${seq}`, streamId: kind === 'answer' ? 'conv-bbbbbbbbbbbb' : 'conv-aaaaaaaaaaaa', direction: kind === 'answer' ? 'sent' : 'received', kind, about: DOC, time: at, created: at, modified: at, content: { kind, about: DOC, ...content } } as any;
}
const anchor = (row: number, column: number) => ({ attachmentId: 'att1', page: 1, bbox: [column * 2, 90 - row * 5, 2, 4] });
const timeOf = (day: number) => Date.parse('2026-01-05T12:00:00Z') / 1000 + (day - 1) * 86400;
const box = (column: number) => ({ grid: { row: 1, column }, anchor: anchor(1, column) });
const mucus = (id: string, column: number, code: string, extra: Record<string, any> = {}) => item('proposed-value', {
  candidateId: id, ...box(column), printed: { label: String(column), value: code },
  proposal: { clientData: { hdsTimePrecision: 'day' }, itemKey: 'body-vulva-mucus-inspect', type: MUCUS, content: { vectors: {}, source: { key: 'creighton', sourceData: { mucus: code } } }, time: timeOf(column) },
  status: 'clear', extraction: EXTRACTION, ...extra
});
const stamp = (id: string, column: number, stampId: string, extra: Record<string, any> = {}) => item('proposed-value', {
  candidateId: id, ...box(column), printed: { label: String(column), value: stampId },
  proposal: { clientData: { hdsTimePrecision: 'day' }, itemKey: STAMP_ITEM, type: 'fertility/chart-stamp-v1', content: { method: 'creighton', stamp: stampId }, time: timeOf(column) },
  status: 'check', extraction: { ...EXTRACTION, backend: 'pixels' }, ...extra
});
const DIFFERS = { status: 'ask', reason: 'stamp-differs' };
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
const dayOf = (e: any) => new Date(e.time * 1000).toISOString().slice(0, 10);
const review = (items: any[], a: ReturnType<typeof actions> | null, extra: Record<string, any> = {}) => (
  <conv.ChartReview conversation={of(items)} actions={a} recorded={[]} dayOf={dayOf} today='2026-02-01' sourceOf={() => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any} lang='en' {...extra} />
);

/** The step-0 chart of D97: boxes 1 to 3 read clearly, each with a sticker; box 4 a sticker alone; the row dated */
const chart = (over: any[] = []) => {
  const q = rowQ();
  return [q, dayAnswer(q, '2026-01-05'), mucus('k1', 1, '10KL'), stamp('s1', 1, 'white-baby'), mucus('k2', 2, '4'), stamp('s2', 2, 'green'), mucus('k3', 3, '6C'), stamp('s4', 4, 'red'), ...over];
};

describe('[STAMP] a box\'s stamp, proposed by a contact (0.88.0, data-model 4.78.0)', () => {
  it('[STAMP1] chartDraftOf: an open stamp in stampIds, never in candidateIds, drawn; a stamp-differs box in askIds', () => {
    const d = conv.chartDraftOf(of(chart([mucus('k6', 6, '0', DIFFERS), stamp('s6', 6, 'green', DIFFERS)])));
    const days = d.days.get(d.rows[0].id)!;
    expect(days.get(1)).toMatchObject({ candidateIds: ['k1'], stampIds: ['s1'], askIds: [] });
    expect(days.get(4)).toMatchObject({ candidateIds: [], stampIds: ['s4'] });
    expect(days.get(6)).toMatchObject({ candidateIds: [], stampIds: [], askIds: ['k6', 's6'] });
    const day4 = d.rows[0].days.find((x: any) => x.day === 4)!;
    expect(day4.state).toBe('draft');
    expect(day4.events.map((e: any) => [e.id, e.type, e.content])).toEqual([['s4', 'fertility/chart-stamp-v1', { method: 'creighton', stamp: 'red' }]]);
  });

  it('[STAMP2] step 0: the row confirm names the codes only; the sticker strip confirms the stickers in 2 taps, each in stampsShown', async () => {
    const a = actions();
    await render(review(chart(), a));
    await click(container.querySelector('[data-chart-row-confirm]'));
    await click(buttons(container.querySelector('[data-chart-row-check]')!)[0]);
    expect(a.confirm.mock.calls.map((x) => x[0])).toEqual([['k1', 'k2', 'k3']]);
    expect(a.confirm.mock.calls[0][3]).toBeUndefined();
    a.confirm.mockClear();
    const strip = container.querySelector('[data-chart-stamps]')!;
    expect([...strip.querySelectorAll('[data-chart-stamp-swatch]')].map((b) => b.getAttribute('aria-label'))).toEqual(['Day 1: White with a baby', 'Day 2: Green', 'Day 4: Red']);
    await click(container.querySelector('[data-chart-stamps-confirm]'));
    const check = container.querySelector('[data-chart-stamps-check]')!;
    expect(check.querySelector('[role="region"]')).not.toBeNull();
    await click(check.querySelector('[data-chart-stamps-yes]'));
    expect(a.confirm.mock.calls.map((x) => [x[0], x[3]])).toEqual([[['s1', 's2', 's4'], ['s1', 's2', 's4']]]);
  });

  it('[STAMP3] the day: the codes\' Confirm leaves the sticker; its own line confirms, changes (all the method\'s stickers, yellow included, 0.89.0) or skips it', async () => {
    const a = actions();
    await render(review(chart(), a));
    await click(dayButton(1));
    const d = detail()!;
    expect(d.querySelector('[data-chart-stamp="s1"]')!.textContent).toContain('Sticker: White with a baby');
    expect(d.querySelector('[data-chart-stamp="s1"] [data-stamp-swatch="white-baby"]')).not.toBeNull();
    await click(button('Confirm', d));
    expect(a.confirm.mock.calls.map((x) => [x[0], x[3]])).toEqual([[['k1'], undefined]]);
    await click(dayButton(1));
    await click(detail()!.querySelector('[data-stamp-confirm="s1"]'));
    expect(a.confirm.mock.calls.at(-1)).toEqual([['s1'], expect.any(Number), undefined, ['s1']]);
    await click(dayButton(4));
    await click(detail()!.querySelector('[data-stamp-change="s4"]'));
    const offered = [...detail()!.querySelectorAll('button[aria-pressed]')].map((b) => b.getAttribute('aria-label'));
    expect(offered).toEqual(['Red', 'Green', 'Green with a baby', 'White with a baby', 'Yellow', 'Yellow with a baby']);
    await click(buttons(detail()!).find((b) => b.getAttribute('aria-label') === 'Green')!);
    await click(button('Save', detail()!));
    expect(a.correct.mock.calls.at(-1)).toEqual(['s4', expect.objectContaining({ itemKey: STAMP_ITEM, content: { method: 'creighton', stamp: 'green' } }), expect.any(Number), undefined, ['s4']]);
    await click(dayButton(2));
    await click(detail()!.querySelector('[data-stamp-skip="s2"]'));
    expect(a.dismiss.mock.calls.at(-1)!.slice(0, 2)).toEqual([['s2'], 'skip']);
  });

  it('[STAMP3Y] (0.89.0, data-model 4.79.0) a yellow sticker is shown and confirmed as any other, no wording of its own', async () => {
    const a = actions();
    const texts = JSON.stringify(CONVERSATION_TEXTS);
    expect(texts).not.toMatch(/instruct|monitri/i);
    await render(review(chart([mucus('k5', 5, '10KL'), stamp('s5', 5, 'yellow'), stamp('s6', 6, 'yellow-baby')]), a));
    const strip = container.querySelector('[data-chart-stamps]')!;
    expect([...strip.querySelectorAll('[data-chart-stamp-swatch]')].map((b) => b.getAttribute('aria-label'))).toEqual(['Day 1: White with a baby', 'Day 2: Green', 'Day 4: Red', 'Day 5: Yellow', 'Day 6: Yellow with a baby']);
    await click(container.querySelector('[data-chart-stamps-confirm]'));
    await click(container.querySelector('[data-chart-stamps-check]')!.querySelector('[data-chart-stamps-yes]'));
    expect(a.confirm.mock.calls.map((x) => [x[0], x[3]])).toEqual([[['s1', 's2', 's4', 's5', 's6'], ['s1', 's2', 's4', 's5', 's6']]]);
    await click(dayButton(5));
    const d = detail()!;
    expect(d.querySelector('[data-chart-stamp="s5"]')!.textContent).toContain('Sticker: Yellow');
    expect(d.querySelector('[data-chart-stamp="s5"] [data-stamp-swatch="yellow"]')).not.toBeNull();
    await click(d.querySelector('[data-stamp-confirm="s5"]'));
    expect(a.confirm.mock.calls.at(-1)).toEqual([['s5'], expect.any(Number), undefined, ['s5']]);
  });

  it('[STAMP4Y] a yellow sticker that differs from the writing: the same card as any colour', async () => {
    const a = actions();
    await render(review(chart([mucus('k6', 6, 'H', DIFFERS), stamp('s6', 6, 'yellow', DIFFERS)]), a));
    await click(dayButton(6));
    const d = detail()!;
    expect(d.querySelector('[data-ask-text]')!.textContent).toBe('The sticker looks Yellow. The writing reads H. Check both against your chart.');
    await click(button('Yes, both as shown', d));
    expect(a.confirm.mock.calls.at(-1)).toEqual([['k6', 's6'], expect.any(Number), undefined, ['s6']]);
  });

  it('[STAMP4] a box whose sticker and writing differ: one card, both shown; Yes names every part, the sticker shown; each part changed alone', async () => {
    const a = actions();
    await render(review(chart([mucus('k6', 6, '0', { ...DIFFERS, printed: { label: '6', value: '0 AD' } }), stamp('s6', 6, 'red', DIFFERS)]), a));
    await click(dayButton(6));
    const d = detail()!;
    expect(d.querySelector('[data-ask-text]')!.textContent).toBe('The sticker looks Red. The writing reads 0 AD. Check both against your chart.');
    expect(d.querySelector('[data-ask-badge]')!.textContent).toBe('Sticker and writing differ');
    expect(d.querySelector('[data-ask-part="s6"] [data-stamp-swatch="red"]')).not.toBeNull();
    expect(button('Confirm', d)).toBeNull();
    await click(button('Yes, both as shown', d));
    expect(a.confirm.mock.calls.at(-1)).toEqual([['k6', 's6'], expect.any(Number), undefined, ['s6']]);
    await click(dayButton(6));
    expect(button('Change the sticker', detail()!)).not.toBeNull();
    expect(button('Change the writing', detail()!)).not.toBeNull();
    await click(button('Change the sticker', detail()!));
    await click(buttons(detail()!).find((b) => b.getAttribute('aria-label') === 'Green')!);
    await click(button('Save', detail()!));
    expect(a.correct.mock.calls.at(-1)).toEqual(['s6', expect.objectContaining({ content: { method: 'creighton', stamp: 'green' } }), expect.any(Number), undefined, ['s6']]);
  });

  it('[STAMP5] a day she recorded the same without a sticker stays to check (hds-feminine-cycle-ui 0.23.0): the sticker on its own line', async () => {
    const a = actions();
    const recorded = [{ id: 'r1', time: timeOf(3), streamIds: ['body-vulva-mucus-inspect'], type: MUCUS, content: { vectors: {}, source: { key: 'creighton', sourceData: { mucus: '6C' } } } }];
    await render(review(chart([stamp('s3', 3, 'white-baby')]), a, { recorded }));
    expect(dayButton(3)).not.toBeNull();
    await click(dayButton(3));
    const d = detail()!;
    expect(d.textContent).toContain('Already in your record');
    expect(d.querySelector('[data-stamp-confirm="s3"]')).not.toBeNull();
  });

  it('[STAMP6] the step: a sticker beside its crop, its swatch; Confirm passes it in stampsShown, and waits while the crop is hidden', async () => {
    const a = actions();
    const c = of([mucus('k1', 1, '10KL'), stamp('s1', 1, 'green')].map((x) => { delete x.content.grid; return x; }));
    const pv = c.proposedValues.find((p: any) => p.candidateId === 's1')!;
    await render(<conv.ConversationStepBubble step={{ kind: 'value', key: 'x', value: pv } as any} conversation={c} contactName='HDS Reader' title='Chart' sourceOf={() => ({ kind: 'image', url: 'data:image/png;base64,AAAA' }) as any} actions={a} />);
    expect(container.querySelector('[data-step-stamp] [data-stamp-swatch="green"]')).not.toBeNull();
    await click(button('Confirm'));
    expect(a.confirm.mock.calls.at(-1)).toEqual([['s1'], expect.any(Number), undefined, ['s1']]);
    await click(button('Hide the document'));
    expect(button('Confirm')!.disabled).toBe(true);
  });

  it('[STAMP8] a sticker refused for good leaves the strip and is said on its day; one whose call failed stays offered', async () => {
    const a = actions();
    a.confirm.mockResolvedValueOnce({ ok: true, refused: [{ candidateId: 's2', reason: 'unit-missing' }] } as any);
    await render(review(chart(), a));
    await click(container.querySelector('[data-chart-stamps-confirm]'));
    await click(container.querySelector('[data-chart-stamps-check]')!.querySelector('[data-chart-stamps-yes]'));
    const swatches = () => [...container.querySelectorAll('[data-chart-stamp-swatch]')].map((b) => b.getAttribute('data-chart-stamp-swatch'));
    expect(swatches()).toEqual(['s1', 's4']);
    await click(dayButton(2));
    expect([...detail()!.querySelectorAll('[role="alert"]')].map((p) => p.textContent)).toEqual(['The unit is not printed: it cannot be saved as it is.']);
    expect(detail()!.querySelector('[data-stamp-confirm="s2"]')).not.toBeNull();
    a.confirm.mockRejectedValueOnce(new Error('offline'));
    await click(container.querySelector('[data-chart-stamps-check]')!.querySelector('[data-chart-stamps-yes]'));
    expect(a.confirm.mock.calls.at(-1)![0]).toEqual(['s1', 's4']);
    expect(swatches()).toEqual(['s1', 's4']);
  });

  it('[STAMP7] the texts in every locale the lib ships; the reason in a value\'s line', () => {
    for (const key of ['ask.stamp-differs', 'ask.confirmBoth', 'ask.changeStamp', 'ask.changeWriting', 'reason.stamp-differs', 'stamp.line', 'stamp.confirm', 'stamp.skip', 'chart.stampsConfirm', 'chart.stampsConfirmOne', 'chart.stampsCheck', 'chart.stampsYes', 'chart.stampsYesOne', 'chart.stampsStrip', 'chart.stampDay']) {
      for (const l of ['en', 'fr', 'es', 'it', 'pt-BR']) expect((CONVERSATION_TEXTS as any)[key][l], key + ' ' + l).toBeTruthy();
    }
    expect(conv.reasonText('stamp-differs')).toBe('Sticker and writing differ');
    expect(conv.isStampValue(stamp('s', 1, 'red').content)).toBe(true);
    expect(conv.stampLabel('creighton', 'green-baby')).toBe('Green with a baby');
  });
});
