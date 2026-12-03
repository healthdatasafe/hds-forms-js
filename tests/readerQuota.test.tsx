// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useReaderQuota, type ReaderQuotaResult, type ReaderQuotaSources } from '../src/conversation/useReaderQuota';
import { ReaderQuotaNotice, type ReaderQuotaNoticeProps } from '../src/conversation/ReaderQuotaNotice';
import { CONVERSATION_TEXTS } from '../src/conversation/conversationTexts';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Plan 128 phase Q: an app does not offer what the Reader would only hold. hds-lib's real `readerQuota`; time faked.
const T0 = Date.parse('2026-12-03T16:30:00Z');
const s = () => Math.floor(Date.now() / 1000);
const MIDNIGHT = Date.parse('2026-12-04T00:00:00Z') / 1000;
const q = (o: Record<string, unknown>): any => ({ v: 1, asOf: s(), version: 1, ...o });
const held = (about: string, time: number, holdCode = 'daily-limit', status = 'on-hold'): any => ({ alertEventId: about + status, kind: 'task-status', hds: { kind: 'task-status', about, status, attempt: 1, ...(status === 'on-hold' ? { holdCode } : {}) }, time, direction: 'received', from: null });

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => { vi.useFakeTimers({ now: T0 }); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root?.unmount()); root = null; host.remove(); vi.useRealTimers(); });

function probe (): { run: (p: ReaderQuotaSources) => Promise<ReaderQuotaResult>; at: (ms: number) => Promise<ReaderQuotaResult>; get: () => ReaderQuotaResult } {
  let latest: any;
  function Probe (p: ReaderQuotaSources) { latest = useReaderQuota(p); return null; }
  return {
    run: async (p) => { await act(async () => { root!.render(<Probe {...p} />); await vi.advanceTimersByTimeAsync(0); }); return latest; },
    at: async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); return latest; },
    get: () => latest
  };
}

describe('[RQH] useReaderQuota', () => {
  it('[RQH1] no source, or none that answers: unknown, everything offered', async () => {
    const p = probe();
    expect((await p.run({})).quota.state).toBe('unknown');
    const down = { api: async () => { throw new Error('offline'); } };
    const r = await p.run({ managed: down, statuses: [null] });
    expect([r.quota.state, r.allows('chart'), r.allows('picture'), r.allows('pdf')]).toEqual(['unknown', true, true, true]);
  });

  it('[RQH2] a fresh hold withdraws pictures until the day ends, or until the document moves', async () => {
    const p = probe();
    const r = await p.run({ statuses: [held('d1', s() - 60)] });
    expect([r.quota.state, r.quota.reason, r.quota.until, r.allows('picture'), r.allows('pdf')]).toEqual(['limited', 'daily-limit', MIDNIGHT, false, true]);
    expect((await p.run({ statuses: [held('d1', s(), '', 'reading')] })).allows('picture')).toBe(true);
    expect((await p.run({ statuses: [held('d1', s() - 60)], isChart: () => true })).quota.what).toEqual(['chart']);
    await p.run({ statuses: [held('d1', s() - 60)] });
    vi.setSystemTime(MIDNIGHT * 1000);
    expect((await p.at(15_000)).quota.state).toBe('unknown');
  });

  const svc = (o: Record<string, unknown>, time = s()): any => ({ alertEventId: 'svc' + String(o.version), kind: 'service-state', hds: { kind: 'service-state', ...o }, time, direction: 'received', from: null });

  it('[RQH5] what the Reader says up front: limited with no document, lifted live with no reload, an older version ignored', async () => {
    const p = probe();
    const limited = svc({ state: 'limited', reason: 'daily-limit', what: ['picture'], scope: 'system', until: MIDNIGHT, version: 5 });
    const r = await p.run({ statuses: [], service: limited });
    expect([r.quota.state, r.quota.until, r.allows('picture'), r.allows('pdf')]).toEqual(['limited', MIDNIGHT, false, true]);
    const managed = { api: async () => [{ error: { id: 'unknown-referenced-resource' } }] };
    const lifted = await p.run({ statuses: [held('d1', s() - 600)], service: svc({ state: 'available', version: 6 }), managed });
    expect([lifted.quota.state, lifted.allows('picture')]).toEqual(['available', true]);
    expect((await p.at(615_000)).quota.state).toBe('unknown');
    expect((await p.run({ statuses: [held('d1', s())], service: svc({ state: 'available', version: 6 }, s() - 60), managed })).allows('picture')).toBe(false);
    await p.run({ service: limited });
    vi.setSystemTime(MIDNIGHT * 1000);
    expect((await p.at(15_000)).allows('picture')).toBe(true);
  });

  it('[RQH6] paused with no end: 25 h, then nothing is claimed; charts alone withdraw a chart only', async () => {
    const p = probe();
    const paused = svc({ state: 'paused', reason: 'paused', version: 5 });
    expect((await p.run({ service: paused })).quota.state).toBe('paused');
    vi.setSystemTime(T0 + 25 * 3600_000 + 2000);
    expect((await p.at(15_000)).quota.state).toBe('unknown');
    const charts = await p.run({ service: svc({ state: 'limited', what: ['chart'], version: 7 }) });
    expect([charts.allows('chart'), charts.allows('picture')]).toEqual([false, true]);
  });

  it('[RQH3] her managed store: paused at once, lifted within 5 minutes or when she comes back to the page', async () => {
    let active = false;
    const reads: string[] = [];
    const managed = { api: async ([c]: any) => { reads.push(c.params.streams[0]); return [{ events: c.params.streams[0] === ':_managed:ai-budget' ? [{ content: { service: 'hds-reader', active, monthlyCapCalls: 1500 } }] : [] }]; } };
    const p = probe();
    const r = await p.run({ managed });
    expect([r.quota.state, r.allows('picture'), r.quota.gauge?.cap]).toEqual(['paused', false, 1500]);
    active = true;
    expect((await p.at(299_000)).quota.state).toBe('paused');
    expect((await p.at(1000)).quota.state).toBe('unknown');
    active = false;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); });
    expect(p.get().quota.state).toBe('paused');
    expect(new Set(reads)).toEqual(new Set([':_managed:ai-budget', ':_managed:ai-usage']));
  });

  it('[RQH4] a session\'s answer counts for a minute; the sessions server is polled with its ETag', async () => {
    const p = probe();
    const envelope = { quota: q({ state: 'limited', reason: 'daily-limit', what: ['picture'] }) };
    expect((await p.run({ envelope })).allows('picture')).toBe(false);
    expect((await p.at(75_000)).allows('picture')).toBe(true);
    const sent: any[] = [];
    let answer: any = { status: 200, ok: true, headers: { get: (h: string) => (h === 'etag' ? '"sessions-1"' : null) }, json: async () => ({ quota: q({ state: 'available' }) }) };
    const server = { baseUrl: 'https://reader.example', key: 'k', fetch: (async (_u: string, i: any) => { sent.push(i.headers); return answer; }) as unknown as typeof fetch };
    expect((await p.run({ server })).quota.state).toBe('available');
    answer = { status: 304, ok: false, headers: { get: () => null }, json: async () => { throw new Error(); } };
    expect((await p.at(120_000)).quota.state).toBe('available');
    expect(sent.length).toBeGreaterThanOrEqual(4);
    expect(sent[1]['if-none-match']).toBe('"sessions-1"');
    answer = { status: 500, ok: false, headers: { get: () => null }, json: async () => null };
    expect((await p.at(120_000)).quota.state).toBe('unknown');
    // a fetch written inline at each render never starts the poll again
    const n = sent.length;
    for (let i = 0; i < 5; i++) await p.run({ server: { ...server, fetch: ((u: any, o: any) => server.fetch(u, o)) as typeof fetch } });
    expect(sent.length).toBe(n);
  });
});

describe('[RQN] ReaderQuotaNotice', () => {
  const show = async (p: ReaderQuotaNoticeProps) => { await act(async () => { root!.render(<ReaderQuotaNotice locale='en' nowS={s()} {...p} />); }); };
  const status = () => host.querySelector('[role=status]') as HTMLElement;
  const button = () => host.querySelector('button');
  const control = <button type='button'>Scan</button>;

  it('[RQN1] offered: the control and an empty polite region; withdrawn: the reason in its place, with the day and what still works', async () => {
    for (const state of ['available', 'unknown']) {
      await show({ quota: q({ state }), what: 'picture', children: control });
      expect([button() != null, status().textContent, status().getAttribute('aria-live')]).toEqual([true, '', 'polite']);
    }
    await show({ quota: q({ state: 'limited', reason: 'daily-limit', what: ['picture'], until: MIDNIGHT + 86_400 }), what: 'picture', children: control });
    expect(button()).toBeNull();
    expect(status().textContent).toBe('Today’s reading limit is reached.Not before December 5, 2026.PDF reports with text are still read; scans and photos wait.');
    await show({ quota: q({ state: 'paused', reason: 'paused', what: ['picture'] }), what: 'chart', stillReads: false, children: control });
    expect([button(), status().textContent]).toEqual([null, 'Reading is paused for now.']);
  });

  it('[RQN2] charts only: a picture control stays with the line, a chart control goes; no reason said when none is known', async () => {
    const charts = q({ state: 'limited', what: ['chart'] });
    await show({ quota: charts, what: 'picture', children: control });
    expect(button()).not.toBeNull();
    expect(status().textContent).toBe('Cycle charts cannot be read now.Other documents are still read.');
    // the month is not used up: never the whole limit's words
    await show({ quota: q({ state: 'limited', reason: 'monthly-limit', what: ['chart'], until: MIDNIGHT + 86_400 }), what: 'chart', stillReads: false, children: control });
    expect([button(), status().textContent]).toEqual([null, 'Cycle charts cannot be read now.Not before December 5, 2026.']);
    await show({ quota: charts, what: 'picture', children: control });
    await show({ quota: charts, what: 'chart', children: control });
    expect(button()).toBeNull();
    await show({ quota: q({ state: 'limited-soon', reason: 'daily-limit' }), what: 'picture', children: control });
    expect([button() != null, status().textContent]).toEqual([true, 'The reading limit is almost reached.']);
  });

  it('[RQN3] the focus of a control withdrawn goes to the reason; a focus elsewhere stays', async () => {
    const paused = q({ state: 'paused', reason: 'paused', what: ['picture'] });
    await show({ quota: q({ state: 'unknown' }), what: 'picture', children: control });
    act(() => { button()!.focus(); });
    await show({ quota: paused, what: 'picture', children: control });
    expect(document.activeElement).toBe(status());
    const other = document.createElement('input');
    document.body.append(other);
    await show({ quota: q({ state: 'unknown' }), what: 'picture', children: control });
    act(() => { other.focus(); });
    await show({ quota: paused, what: 'picture', children: control });
    expect(document.activeElement).toBe(other);
    other.remove();
    // a focused child that left inside the control, then a focus elsewhere: not taken back
    const box = document.createElement('input');
    document.body.append(box);
    await show({ quota: q({ state: 'unknown' }), what: 'picture', children: control });
    act(() => { button()!.focus(); });
    await show({ quota: q({ state: 'unknown' }), what: 'picture', children: <p>closed</p> });
    act(() => { box.focus(); });
    await show({ quota: paused, what: 'picture', children: <p>closed</p> });
    expect(document.activeElement).toBe(box);
    box.remove();
  });

  it('[RQN4] read again is said only when the engine says available after a limit', async () => {
    await show({ quota: q({ state: 'paused', reason: 'paused' }), what: 'picture' });
    await show({ quota: q({ state: 'unknown' }), what: 'picture' });
    expect(status().textContent).toBe('');
    await show({ quota: q({ state: 'paused', reason: 'paused' }), what: 'picture' });
    await show({ quota: q({ state: 'available' }), what: 'picture' });
    expect(status().textContent).toBe('Reading is available again.');
    // over a state that ended by itself too, once; not said without a limit before
    await show({ quota: q({ state: 'limited', what: ['picture'] }), what: 'picture' });
    await show({ quota: q({ state: 'unknown' }), what: 'picture' });
    await show({ quota: q({ state: 'available' }), what: 'picture' });
    expect(status().textContent).toBe('Reading is available again.');
    await show({ quota: q({ state: 'unknown' }), what: 'picture' });
    await show({ quota: q({ state: 'available' }), what: 'picture' });
    expect(status().textContent).toBe('');
  });

  it('[RQN5] every quota text is in the five languages, and holds no number', () => {
    const keys = Object.keys(CONVERSATION_TEXTS).filter((k) => k.startsWith('quota.')) as Array<keyof typeof CONVERSATION_TEXTS>;
    expect(keys.length).toBe(10);
    for (const k of keys) {
      const t = CONVERSATION_TEXTS[k] as Record<string, string>;
      expect(Object.keys(t).sort()).toEqual(['en', 'es', 'fr', 'it', 'pt-BR']);
      for (const x of Object.values(t)) expect(x).not.toMatch(/\d/);
    }
  });
});
