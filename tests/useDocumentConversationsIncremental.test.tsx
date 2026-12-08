// @vitest-environment happy-dom
/**
 * 0.86.0 (hds-lib 2.120.0): the hook read again on each alert reads only what changed. hds-lib's real reads against an account
 * faked at the API: the requests of each read, and the entries a whole read gives.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useDocumentConversations } from '../src/conversation/useDocumentConversations';
import type { ConversationRel, DocumentConversationsState } from '../src/conversation/useDocumentConversations';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ALERT = 'notification/alert-cmc';
const CONV = 'message/hds-conversation-v1';
const COLL = ':_cmc:apps:a:c:collectors:x';
const RECEIVED = 'conv-aaaaaaaaaaaa';
const SENT = 'conv-bbbbbbbbbbbb';

/** An account as the platform answers: events.get (streams, types, related, state, modifiedSince, deletions, pages), streams.get, getOne */
function account () {
  const s = { events: new Map<string, any>(), deletions: [] as any[], clock: 1_000_000, calls: [] as string[] };
  const put = (e: any): void => { s.clock++; const prev = s.events.get(e.id); s.events.set(e.id, { created: prev?.created ?? s.clock, ...prev, ...e, modified: s.clock }); };
  const remove = (id: string): void => { s.events.delete(id); s.clock++; s.deletions.push({ id, deleted: s.clock }); };
  const matches = (e: any, p: any): boolean => (p.streams == null || e.streamIds.some((id: string) => p.streams.includes(id))) &&
    (p.types == null || p.types.includes(e.type)) &&
    (p.clientData == null || p.clientData.every((q: any) => Object.hasOwn(e.clientData?.related ?? {}, q.path.replace(/^related\./, '')))) &&
    (p.state === 'all' || e.trashed !== true) &&
    (p.modifiedSince == null || e.modified >= p.modifiedSince);
  const one = (method: string, p: any, inBatch = false): any => {
    if (!inBatch) s.calls.push(method === 'events.get' ? `events.get${p.modifiedSince != null ? ' changes' : ''}` : method);
    if (method === 'streams.get') {
      return { streams: [RECEIVED, SENT].map((id, i) => ({ id, parentId: 'conversation-items', clientData: { hdsConversationItems: { relationship: 'acc1', direction: i === 0 ? 'received' : 'sent' } } })) };
    }
    if (method === 'events.getOne') {
      const e = s.events.get(p.id);
      return e != null ? { event: structuredClone(e) } : { error: { id: 'unknown-resource' } };
    }
    const all = [...s.events.values()].filter((e) => matches(e, p)).sort((a, b) => b.time - a.time);
    const res: any = { events: all.slice(p.skip ?? 0, (p.skip ?? 0) + (p.limit ?? 20)).map((e) => structuredClone(e)) };
    if (p.includeDeletions === true) res.eventDeletions = s.deletions.filter((d) => d.deleted >= p.modifiedSince);
    return res;
  };
  const connection = {
    // the server's clock, as pryv measures it: local time + deltaTime
    get deltaTime () { return s.clock - Date.now() / 1000; },
    // her own (personal) access, which gets the deletion records (hds-lib >= 2.121.1 asks before reading items in part)
    accessInfo: async () => ({ type: 'personal' }),
    apiOne: async (method: string, p: any, key?: string) => { const r = one(method, p); return key != null ? r[key] : r; },
    api: async (calls: any[]) => { s.calls.push(`batch(${calls.map((c) => c.method).join(',')})`); return calls.map((c) => one(c.method, c.params, true)); }
  };
  return { s, put, remove, connection };
}

const alert = (id: string, time: number, about: string, status = 'reading') => ({ id, time, type: ALERT, streamIds: [COLL], content: { hds: { kind: 'task-status', about, status, attempt: 1 }, from: { username: 'reader', host: 'x' } } });
const question = (id: string, time: number, about: string) => ({ id, time, type: CONV, streamIds: [RECEIVED], clientData: { related: { [about]: true } }, content: { kind: 'question', about, code: 'x-acme-which', options: ['a'] } });
const doc = (id: string) => ({ id, time: 1, type: 'document/pdf', streamIds: ['documents'] });

const rel: ConversationRel = { accessId: 'acc1', localCollectorStreamId: COLL, grantedPermissions: [{ streamId: 'documents', level: 'read' } as any] };
const rels = [rel];
const NONE: any[] = [];

let root: Root | null = null;
let state: DocumentConversationsState;
function Host ({ connection, alertKey, incremental }: { connection: any; alertKey: string; incremental?: boolean }) {
  state = useDocumentConversations(connection, rels, { alertEventsKey: alertKey, documentAlerts: NONE, autoConfirmIdentity: false, ...(incremental != null ? { incremental } : {}) });
  return null;
}
async function show (connection: any, alertKey: string, incremental?: boolean): Promise<void> {
  root ??= createRoot(document.createElement('div'));
  await act(async () => { root!.render(<Host connection={connection} alertKey={alertKey} incremental={incremental} />); });
}
/** What a host sees of the entries (the actions are new functions on each read) */
const seen = (s: DocumentConversationsState) => s.documents.map((d) => ({ ...d, actions: undefined, rel: undefined }));
/** The entries a hook reading whole gives, on another root */
async function wholeRead (connection: any): Promise<unknown> {
  const other = createRoot(document.createElement('div'));
  let got: DocumentConversationsState | null = null;
  function Whole () { got = useDocumentConversations(connection, rels, { alertEventsKey: '', documentAlerts: NONE, autoConfirmIdentity: false, incremental: false }); return null; }
  await act(async () => { other.render(<Whole />); });
  const out = seen(got!);
  act(() => other.unmount());
  return out;
}

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { act(() => root?.unmount()); root = null; vi.restoreAllMocks(); });

describe('useDocumentConversations: incremental reads (0.86.0)', () => {
  it('[INC1] first read whole; a new alert key with nothing changed: one request per stream, no document read; a change: that document only', async () => {
    const a = account();
    // her app's own alerts (sent), about documents of the past: they make a big stream and no entry
    for (let i = 0; i < 2500; i++) a.put(i < 3 ? alert('a' + i, 1000 + i, 'doc' + i) : { ...alert('a' + i, 1000 + i, 'old' + i, 'received'), content: { hds: { kind: 'task-status', about: 'old' + i, status: 'received', attempt: 1 } } });
    for (let i = 0; i < 3; i++) { a.put(doc('doc' + i)); a.put(question('q' + i, 5000 + i, 'doc' + i)); }
    await show(a.connection, 'k0');
    expect(a.s.calls.filter((c) => c === 'events.get').length, 'the alerts every page, the items one').toBe(6);
    expect(a.s.calls).toContain('streams.get');
    expect(state.documents.map((d) => d.about).sort()).toEqual(['doc0', 'doc1', 'doc2']);
    const first = seen(state);

    a.s.calls.length = 0;
    await show(a.connection, 'k1');
    expect(a.s.calls, 'idle: what changed in the alerts and the items, nothing else').toEqual(['events.get changes', 'events.get changes']);
    expect(seen(state)).toEqual(first);

    a.put(alert('new', 9000, 'doc1', 'thinking'));
    a.put(question('q9', 9001, 'doc1'));
    a.remove('q1');
    a.s.calls.length = 0;
    await show(a.connection, 'k2');
    expect(a.s.calls.filter((c) => c.startsWith('events.get'))).toEqual(['events.get changes', 'events.get changes']);
    expect(a.s.calls.filter((c) => c.startsWith('batch')), 'the document whose conversation changed').toEqual(['batch(events.getOne)']);
    expect(seen(state)).toEqual(await wholeRead(a.connection));
  });

  it('[INC2] reload() with nothing changed: one request per stream, no document (0.86.1); reload({ whole: true }): all whole; incremental false: as before', async () => {
    const a = account();
    for (let i = 0; i < 3; i++) { a.put(alert('a' + i, 1000 + i, 'doc' + i)); a.put(doc('doc' + i)); }
    await show(a.connection, 'k0');
    a.s.calls.length = 0;
    await act(async () => { state.reload(); });
    expect(a.s.calls).toEqual(['events.get changes', 'events.get changes']);
    a.s.calls.length = 0;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(a.s.calls, 'back to the front: every document again').toEqual(['events.get changes', 'events.get changes', 'batch(events.getOne,events.getOne,events.getOne)']);
    a.s.calls.length = 0;
    await act(async () => { state.reload({ whole: true }); });
    expect(a.s.calls.sort()).toEqual(['batch(events.getOne,events.getOne,events.getOne)', 'events.get', 'events.get', 'streams.get']);
    act(() => root?.unmount()); root = null;
    await show(a.connection, 'k0', false);
    a.s.calls.length = 0;
    await show(a.connection, 'k1', false);
    expect(a.s.calls.sort()).toEqual(['batch(events.getOne,events.getOne,events.getOne)', 'events.get', 'events.get', 'streams.get']);
  });

  it('[INC4] reload() after an answer (0.86.1): the answered document only, and the entries a whole read gives', async () => {
    const a = account();
    for (let i = 0; i < 3; i++) { a.put(alert('a' + i, 1000 + i, 'doc' + i)); a.put(doc('doc' + i)); a.put(question('q' + i, 2000 + i, 'doc' + i)); }
    await show(a.connection, 'k0');
    expect(state.documents.map((d) => d.conversation.answers.length)).toEqual([0, 0, 0]);
    // what an answer writes: her answer on her sent child (with its document in related), its alert, and the document itself
    // when the answer changes it (a proposed document's date and kind, filing it elsewhere)
    a.put({ id: 'ans1', time: 3000, type: CONV, streamIds: [SENT], clientData: { related: { doc1: true, q1: true } }, content: { kind: 'answer', about: 'doc1', inReplyTo: 'q1', action: 'choose', value: 'a' } });
    a.put({ id: 'ans1-alert', time: 3000, type: ALERT, streamIds: [COLL], content: { hds: { kind: 'answer', eventId: 'ans1', inReplyTo: 'q1', about: 'doc1' } } });
    a.put({ ...doc('doc1'), streamIds: ['documents-lab'] });
    a.s.calls.length = 0;
    await act(async () => { state.reload(); });
    expect(a.s.calls).toEqual(['events.get changes', 'events.get changes', 'batch(events.getOne)']);
    expect(state.documents.find((d) => d.about === 'doc1')!.conversation.answers.map((i) => i.id)).toEqual(['ans1']);
    expect(seen(state)).toEqual(await wholeRead(a.connection));
  });

  it('[INC3] a document trashed or deleted with its conversation changed is seen gone, as a whole read sees it', async () => {
    const a = account();
    for (let i = 0; i < 2; i++) { a.put(alert('a' + i, 1000 + i, 'doc' + i)); a.put(doc('doc' + i)); }
    await show(a.connection, 'k0');
    expect(state.documents.map((d) => d.gone)).toEqual([false, false]);
    a.put({ ...doc('doc0'), trashed: true });
    a.remove('doc1');
    a.put(alert('b0', 2000, 'doc0', 'done'));
    a.put(alert('b1', 2001, 'doc1', 'done'));
    await show(a.connection, 'k1');
    expect(state.documents.map((d) => d.gone)).toEqual([true, true]);
    expect(seen(state)).toEqual(await wholeRead(a.connection));
  });
});
