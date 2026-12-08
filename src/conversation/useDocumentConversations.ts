import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cmcConversation, cmcDocuments, getHDSModel, HDSProfile } from 'hds-lib';
import type { pryv as Pryv, ConversationAlert, ConversationItem, DocumentAlert, DocumentConversation, ScopePermission } from 'hds-lib';
import type { ConversationActions, ConversationOutcome } from './conversationRun';
import type { OtherName } from './otherNames';

/** A relationship as the conversation reads it (hds-lib `CmcRelationship` fits) */
export interface ConversationRel {
  accessId: string;
  localCollectorStreamId?: string | null;
  grantedPermissions: ScopePermission[];
  appCode?: string | null;
}

/** One document's conversation with a contact, with what a host needs to show it and answer it */
export interface DocumentConversationData {
  /** `<accessId>:<document event id>` */
  key: string;
  rel: ConversationRel;
  /** The document's event id */
  about: string;
  conversation: DocumentConversation;
  /** The document is deleted or trashed (0.85.0): its hold holds nothing, left out of `useReaderQuota({ statuses })` */
  gone: boolean;
  /** The latest `task-status` of the document (R4) */
  status: ConversationAlert | null;
  notices: ConversationAlert[];
  /** The engines vouched for the relationship's app (R9) */
  engines: string[];
  /** Where it sits in a thread: the contact's first alert or item about the document */
  time: number;
  /**
   * Her app is still checking which values her record already holds (`autoMarkDuplicates`): a host shows no step yet,
   * so a value she has is never offered to save
   */
  checking: boolean;
  /**
   * The document event, read when the contact proposed its date and kind (4.26.0), for `nextStep`'s `document`; else
   * null
   */
  document: DocumentEvent | null;
  actions: ConversationActions;
}

type DocumentEvent = { id: string; type?: string; trashed?: boolean; streamIds?: string[]; time?: number; content?: any; clientData?: Record<string, any> };

export interface DocumentConversationsState {
  documents: DocumentConversationData[];
  /** Her answers, each with the document it is about */
  answers: Array<{ item: ConversationItem; document: DocumentConversationData }>;
  /** Notices about no document (`typed-text-not-read`) */
  looseNotices: ConversationAlert[];
  /**
   * What each contact last said it can be asked (0.84.0, data-model 4.75.0, `service-state`), by the relationship's `accessId`:
   * the alert with the highest `version`. For `useReaderQuota({ service })`, never a line of the conversation
   */
  serviceStates: Record<string, ConversationAlert>;
  failed: boolean;
  /**
   * Read again: what changed in the conversation, and the documents whose conversation changed or that are new (0.86.1;
   * 0.86.0 read every document again). `{ whole: true }`: the conversation whole and every document again (incremental
   * reads only, `incremental`; without them every read is whole)
   */
  reload: (opts?: { whole?: boolean }) => void;
}

export interface DocumentConversationsOptions {
  /** Changes when an alert arrives (the host's live events): the conversation is read again */
  alertEventsKey: string;
  /** The relationships' document alerts (hds-lib `listDocumentAlerts`, each with its collectors stream): R11 */
  documentAlerts: Array<DocumentAlert & { stream: string }>;
  /** Creates the model streams of the items about to be written (an account that never used an item has none) */
  provisionStreams?: (streamIds: string[]) => Promise<void>;
  /** After her app granted a relationship its conversation children: its grant changed, read the relationships again */
  onGranted?: () => Promise<void> | void;
  /** Answer `is-this-yours` itself on a profile match (R3, `basis: profile-match`); default true */
  autoConfirmIdentity?: boolean;
  /**
   * Her other names (data-model 4.47.0, the `contact/other-name-v1` contents of her `other-names` events, trashed ones
   * left out): the profile match also compares them (R3), on an hds-lib that reads `ProfileForMatch.otherNames`. Absent
   * or null: her profile only, as before. A document tried before they arrived is tried again with them.
   */
  otherNames?: readonly OtherName[] | null;
  /** Mark the proposed values her record already holds (R3, `basis: existing-value`); default true */
  autoMarkDuplicates?: boolean;
  /**
   * A managed session: a delegate acts for her account. `{ role }` (0.72.0, data-model 4.63.0, hds-lib 2.92.0): the role
   * the delegate declared (a `professional-role` key); Confirm and Change write each value `confirmedBy: 'delegate'` with
   * `hdsCuration` `confirm` and that role. `true`, or no role: values are never confirmed or corrected here, the actions
   * refuse with `managed-session` and carry `canConfirm: false`. Either way the actions carry `managed`, and a delegate's
   * `not-mine` once a value of the document is written refuses with `delegate-not-mine` (a third party never removes her
   * values). A delegate corrects a written value by curation.
   */
  managed?: boolean | { role: string };
  /**
   * 0.82.0 (hds-lib 2.110.0): the documents (event ids) a host shows, e.g. `[documentId]` on a page about one document.
   * Only their items are read (hds-lib asks the platform for each document's items, `listConversationItems` `abouts`),
   * only they get an entry, and the automatic steps (duplicates, profile match, proposed documents, notes) run for
   * them only. The entries are those a read of every document gives for them. Absent or null: every document of the
   * relationships, as before.
   */
  abouts?: readonly string[] | null;
  /**
   * 0.86.0 (hds-lib 2.120.0, `cmcConversation.createReadCache`): the conversation is read whole once, then, each time
   * `alertEventsKey` changes, only what changed since (one request per stream when nothing did: alerts, items), with the
   * same entries; the documents are read again only when new or when their conversation changed. So does `reload()`
   * (0.86.1: an answer always adds an item about its document, which reads that document again). Whole again every
   * `wholeEveryS` seconds (an hour), and on `reload({ whole: true })` (also every document: a host that changed a
   * document with no conversation about it); every document again when the app comes back to the front, and when the
   * relationships or the shared documents change. Default on; false: every read whole, as before. An hds-lib before
   * 2.120.0 reads whole.
   */
  incremental?: boolean | { wholeEveryS?: number; overlapS?: number };
}

/** What hds-lib 2.120.0 adds, read so that an older one still works (every read whole) */
type ReadCache = { wholeEveryS: number; requests: number };
const createReadCache = (cmcConversation as unknown as { createReadCache?: (o?: { wholeEveryS?: number; overlapS?: number }) => ReadCache | null }).createReadCache;

/** What changed in a document's conversation, as a key: its alerts and items, each with when it changed */
function conversationSignatures (alerts: ConversationAlert[], items: ConversationItem[]): Map<string, string> {
  const parts = new Map<string, string[]>();
  const add = (about: unknown, part: string): void => {
    if (typeof about !== 'string') return;
    if (!parts.has(about)) parts.set(about, []);
    parts.get(about)!.push(part);
  };
  for (const a of alerts) add(a.hds?.about, `${a.alertEventId}@${a.time}`);
  for (const i of items) add(i.about, `${i.id}@${i.modified}`);
  return new Map([...parts].map(([about, list]) => [about, list.sort().join(',')]));
}

const SETTLED = new Set(['awaiting-answers', 'done']);

/** An other name with its string parts only (`contact/other-name-v1` content), as hds-lib's match reads it */
function plainName (o: OtherName): { given?: string; family?: string; use?: string } {
  return {
    ...(typeof o.given === 'string' ? { given: o.given } : {}),
    ...(typeof o.family === 'string' ? { family: o.family } : {}),
    ...(typeof o.use === 'string' ? { use: o.use } : {})
  };
}

/**
 * What her app checks before she sees a step, for a document once the contact waits for her answers: whether her
 * record holds its open values. One key per open value (and `is-this-yours` state): a value that arrives, or the
 * identity answered, is checked again; her own answers are not.
 */
function duplicateKeys (d: { key: string; status: ConversationAlert | null; conversation: DocumentConversation }): Array<{ k: string; candidateId: string }> {
  if (!SETTLED.has(String(d.status?.hds?.status ?? ''))) return [];
  const conv = d.conversation;
  if (conv.identity === 'open' || conv.identity === 'not-mine') return [];
  return conv.proposedValues.filter((p) => p.state === 'open').map((p) => ({ k: `${d.key}|${conv.identity}|${p.item.id}:${p.item.modified}`, candidateId: p.candidateId }));
}

interface Read {
  rel: ConversationRel;
  alerts: ConversationAlert[];
  /** The items of the documents read (of `abouts` when given) */
  items: ConversationItem[];
  /** The documents the conversation is about (`aboutsOf`), of `abouts` when given */
  abouts: string[];
  /** The documents the contact proposed a date and kind for, by id */
  documents: Record<string, DocumentEvent>;
  /** Where each document is, by id: null when it is gone, absent when it was not read */
  streamIds: Record<string, string[] | null>;
}

/** The documents a conversation is about, as the contact's alerts and the items name them */
function aboutsOf (alerts: ConversationAlert[], items: ConversationItem[]): Set<string> {
  const abouts = new Set<string>();
  for (const a of alerts) if (a.direction === 'received' && typeof a.hds.about === 'string' && a.kind !== 'answer') abouts.add(a.hds.about);
  for (const i of items) abouts.add(i.about);
  return abouts;
}

/** Whether the grant reads a document, as the platform decides; one not read or gone: whether it reads them all */
function grantReads (rel: ConversationRel, streamIds: string[] | null | undefined): boolean {
  return streamIds != null ? cmcDocuments.readsDocument(rel.grantedPermissions, { streamIds }) : cmcDocuments.sharesAllDocuments(rel.grantedPermissions);
}

/** hds-lib's reason on a refused call (`HDSLibError` carries it in its inner object) */
function reasonOf (e: unknown): string {
  const err = e as { innerObject?: { reason?: string }; reason?: string } | null;
  return err?.innerObject?.reason ?? err?.reason ?? 'failed';
}

type Refused = Array<{ candidateId: string; reason: string }>;

/** The candidates hds-lib refused, from its result or from the error it throws when an alert was not posted */
function refusedOf (from: unknown): Refused {
  const refused = (from as { refused?: unknown } | null)?.refused;
  return Array.isArray(refused) ? refused : [];
}

/** Her confirm of a value already answered (a second tap after a write that failed in the middle) is not refused: the reload shows it */
function notAnswered (out: ConversationOutcome): ConversationOutcome {
  return out.ok && out.refused != null ? { ...out, refused: out.refused.filter((r) => r.reason !== 'answered') } : out;
}

/**
 * The person's side of the standard conversation with her contacts (data-model CONVERSATION.md, hds-lib
 * `cmcConversation`), for any contact and any HDS app: per relationship with a system channel, the conversation alerts
 * on its collectors stream and the items on its two conversation children, settled per document (`conversationOf`),
 * with the actions that answer them. A document gets an entry only when it is shared in that relationship, or covered
 * by its grant (R11). Read again when an alert arrives (`alertEventsKey`), after each answer, and when the app comes
 * back to the front. A contact that talks with no children yet gets them (her app creates and grants them, once per
 * relationship and screen). On `is-this-yours`, when the printed name and birth date match her profile, her app answers
 * itself, once per document. 0.86.0: read again, it reads only what changed (`incremental`), so a host may poll it.
 */
export function useDocumentConversations (connection: Pryv.Connection | null, rels: ConversationRel[], opts: DocumentConversationsOptions): DocumentConversationsState {
  const provisionRef = useRef(opts.provisionStreams);
  const grantedRef = useRef(opts.onGranted);
  const ensured = useRef(new Set<string>());
  const [reads, setReads] = useState<{ key: string; list: Read[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  // what the next read reads again whole: every document (the app back to the front, `reload({ whole })`), the conversation too
  // (`reload({ whole })`). 0.86.1: a plain reload (after an answer) reads only the documents whose conversation changed
  const nextRead = useRef({ documents: false, whole: false });
  const readAgain = useCallback((o: { documents: boolean; whole: boolean }) => {
    nextRead.current = { documents: nextRead.current.documents || o.documents, whole: nextRead.current.whole || o.whole };
    setVersion((v) => v + 1);
  }, []);
  const reload = useCallback((o?: { whole?: boolean }) => readAgain({ documents: o?.whole === true, whole: o?.whole === true }), [readAgain]);
  // 0.86.0: incremental reads, kept for the hook's life (hds-lib keeps them by connection)
  const incremental = opts.incremental ?? true;
  const [cache] = useState<ReadCache | null>(() => incremental === false || createReadCache == null ? null : createReadCache(typeof incremental === 'object' ? incremental : {}));
  /** What was kept from the last reads: each relationship's children, the documents read, what their conversation was */
  const kept = useRef({ streams: new Map<string, { received: string; sent: string }>(), documents: new Map<string, { event?: DocumentEvent; error?: { id?: string } }>(), signatures: new Map<string, string>(), documentsAt: 0, keys: '', connection: null as Pryv.Connection | null });
  const answering = useRef<Promise<unknown>>(Promise.resolve());
  const relKey = rels.map((r) => `${r.accessId}:${r.localCollectorStreamId ?? ''}:${r.grantedPermissions.map((p) => `${p.streamId ?? ''}=${p.level ?? ''}`).join(',')}`).join('|');
  const relsRef = useRef(rels);
  // the latest host values, for the effects below (declared first, so they run first) and the actions' callbacks
  useEffect(() => {
    provisionRef.current = opts.provisionStreams;
    grantedRef.current = opts.onGranted;
    relsRef.current = rels;
  });
  const provision = useCallback((ids: string[]) => provisionRef.current?.(ids) ?? Promise.resolve(), []);
  // the documents shown, by value: a list the host rebuilds on each render is the same documents
  const only = opts.abouts ?? null;
  const aboutsKey = only == null ? '*' : JSON.stringify([...new Set(only)].sort());
  const readKey = `${relKey}#${aboutsKey}`;

  // R11: the documents each relationship may talk about: shared in it now, or read by its grant
  const sharedIn = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const a of opts.documentAlerts) {
      if (a.direction !== 'sent' || a.kind !== 'document-shared' || !a.current) continue;
      if (!out.has(a.stream)) out.set(a.stream, new Set());
      out.get(a.stream)!.add(a.eventId);
    }
    return out;
  }, [opts.documentAlerts]);
  // a document shared or taken back changed its streams: read again
  const sharedKey = [...sharedIn].map(([stream, ids]) => `${stream}:${[...ids].sort().join(',')}`).sort().join('|');

  useEffect(() => {
    const withChannel = relsRef.current.filter((r) => r.localCollectorStreamId != null);
    if (connection == null || withChannel.length === 0) { setReads(null); return; }
    const shown: Set<string> | null = aboutsKey === '*' ? null : new Set(JSON.parse(aboutsKey) as string[]);
    // incremental (0.86.0): what this read reads whole. Without a cache, everything, as before
    const k = kept.current;
    const keys = `${readKey}#${sharedKey}`;
    const whole = cache == null || nextRead.current.whole;
    if (k.connection !== connection) { k.connection = connection; k.streams.clear(); k.signatures.clear(); k.keys = ''; }
    const allDocuments = whole || nextRead.current.documents || k.keys !== keys || Date.now() - k.documentsAt >= (cache?.wholeEveryS ?? 0) * 1000;
    nextRead.current = { documents: false, whole: false };
    if (allDocuments) { k.documents.clear(); k.documentsAt = Date.now(); }
    if (whole) k.streams.clear();
    k.keys = keys;
    const read = cache == null ? {} : { cache, ...(whole ? { whole: true } : {}) };
    let cancelled = false;
    (async () => {
      try {
        let granted = false;
        type DocumentResult = { event?: DocumentEvent; error?: { id?: string } };
        type DocumentRead = DocumentResult[] | null;
        const readDocuments = async (ids: string[]): Promise<DocumentRead> => {
          try {
            return await connection.api(ids.map((id) => ({ method: 'events.getOne', params: { id } })) as any) as DocumentRead;
          } catch (e) {
            console.warn('[conversation] documents not read:', e);
            return null;
          }
        };
        // the documents read again, kept when they said where they are or that they are gone; one not read is read next time
        const keepDocuments = (ids: string[], results: DocumentRead): void => {
          if (cancelled) return;
          for (const [i, id] of ids.entries()) {
            const r = results?.[i];
            if (r != null && (r.event != null || r.error?.id === 'unknown-resource')) k.documents.set(id, r);
            else k.documents.delete(id);
          }
        };
        // the relationships read together, each one's alerts and children together, and the documents shown with them
        const list: Read[] = await Promise.all(withChannel.map(async (rel): Promise<Read> => {
          const shownFirst = shown != null && shown.size > 0 && allDocuments ? [...shown] : null;
          const [alerts, found, shownRead] = await Promise.all([
            cmcConversation.listConversationAlerts(connection, rel.localCollectorStreamId!, read),
            k.streams.get(rel.accessId) ?? cmcConversation.conversationStreamsFor(connection, rel.accessId),
            shownFirst != null ? readDocuments(shownFirst) : Promise.resolve(null)
          ]);
          if (shownFirst != null) keepDocuments(shownFirst, shownRead);
          let streams = found;
          if (streams != null && cache != null) k.streams.set(rel.accessId, streams);
          if (streams == null && alerts.some((a) => a.direction === 'received') && !ensured.current.has(rel.accessId)) {
            ensured.current.add(rel.accessId);
            try {
              const made = await cmcConversation.ensureConversationStreams(connection, rel as any);
              streams = { received: made.received, sent: made.sent };
              granted = true;
            } catch (e) {
              console.warn('[conversation] children not created:', e);
            }
          }
          const listed = streams != null ? await cmcConversation.listConversationItems(connection, streams, shown != null ? { abouts: [...shown], ...read } : read) : [];
          // an hds-lib before 2.110.0 reads every document: kept to those shown here
          const items = shown != null ? listed.filter((i) => shown.has(i.about)) : listed;
          // a proposed document is a step only against the document itself (which fields still wait on it)
          const documents: Record<string, DocumentEvent> = {};
          const proposed = new Set(items.filter((i) => i.kind === 'proposed-document').map((i) => i.about));
          // R11: whether the grant reads a document depends on the streams it is in
          const streamIds: Read['streamIds'] = {};
          const abouts = [...aboutsOf(alerts, items)].filter((about) => shown == null || shown.has(about));
          // the documents read again: all of them (above), else those new or whose conversation changed
          const signatures = conversationSignatures(alerts, items);
          const changed = (about: string): boolean => k.signatures.get(`${rel.accessId}|${about}`) !== (signatures.get(about) ?? '');
          const again = shownFirst != null ? [] : abouts.filter((about) => !k.documents.has(about) || changed(about));
          const results = new Map<string, DocumentResult>();
          for (const [i, id] of (shownFirst ?? []).entries()) if (shownRead?.[i] != null) results.set(id, shownRead[i]);
          if (again.length > 0) {
            const got = await readDocuments(again);
            for (const [i, id] of again.entries()) if (got?.[i] != null) results.set(id, got[i]);
            keepDocuments(again, got);
          }
          if (!cancelled) for (const about of abouts) k.signatures.set(`${rel.accessId}|${about}`, signatures.get(about) ?? '');
          for (const about of abouts) {
            const { event, error } = results.get(about) ?? k.documents.get(about) ?? {};
            if (event?.trashed === true) streamIds[about] = null;
            else if (event?.streamIds != null) streamIds[about] = event.streamIds;
            else if (event != null || error?.id === 'unknown-resource') streamIds[about] = null;
            else if (error != null) console.warn('[conversation] document not read:', error);
            if (event != null && proposed.has(about)) documents[about] = event;
          }
          return { rel, alerts, items, abouts, documents, streamIds };
        }));
        if (!cancelled) { setReads({ key: readKey, list }); setFailed(false); }
        if (granted) await grantedRef.current?.();
      } catch (e) {
        console.warn('[conversation] not read:', e);
        if (!cancelled) setFailed(true);
      }
    })();
    // back to the front: every document again (one may have changed meanwhile with nothing said about it)
    const onVisible = (): void => { if (document.visibilityState === 'visible') readAgain({ documents: true, whole: false }); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); };
  }, [connection, readKey, aboutsKey, sharedKey, opts.alertEventsKey, version, readAgain, cache]);

  const autoDuplicates = opts.autoMarkDuplicates !== false;
  const managedRole = typeof opts.managed === 'object' && opts.managed != null && typeof opts.managed.role === 'string' && opts.managed.role !== '' ? opts.managed.role : null;
  const managed = opts.managed === true || managedRole != null;
  const dupTried = useRef(new Set<string>());
  const [dupDone, setDupDone] = useState<ReadonlySet<string>>(() => new Set());

  const state = useMemo(() => {
    const documents: DocumentConversationData[] = [];
    const answers: DocumentConversationsState['answers'] = [];
    const looseNotices: ConversationAlert[] = [];
    const serviceStates: Record<string, ConversationAlert> = {};
    if (connection == null || reads == null || reads.key !== readKey) return { documents, answers, looseNotices, serviceStates };
    for (const { rel, alerts, items, abouts, documents: docEvents, streamIds } of reads.list) {
      const fromContact = alerts.filter((a) => a.direction === 'received');
      const allowed = (about: string): boolean => (sharedIn.get(rel.localCollectorStreamId!)?.has(about) ?? false) || grantReads(rel, streamIds[about]);
      for (const a of fromContact) if (a.kind === 'notice' && a.hds.about == null) looseNotices.push(a);
      const said = cmcConversation.serviceStateOf(fromContact);
      if (said != null) serviceStates[rel.accessId] = said;
      const engines = cmcConversation.vouchedEnginesFor(rel.appCode);
      for (const about of abouts) {
        if (!allowed(about)) continue;
        const conversation = cmcConversation.conversationOf(items, about);
        const mine = fromContact.filter((a) => a.hds.about === about);
        const times = [...mine.map((a) => a.time), ...conversation.received.map((i) => i.created)];
        const key = `${rel.accessId}:${about}`;
        const status = cmcConversation.taskStatusOf(alerts, about);
        const dupKeys = autoDuplicates ? duplicateKeys({ key, status, conversation }) : [];
        const doc: DocumentConversationData = {
          key,
          rel,
          about,
          conversation,
          gone: streamIds[about] === null,
          status,
          notices: mine.filter((a) => a.kind === 'notice'),
          engines,
          time: times.length > 0 ? Math.min(...times) : 0,
          checking: dupKeys.some(({ k }) => !dupDone.has(k)),
          document: docEvents[about] ?? null,
          // `answering` is the queue the actions chain on when she answers, never read here
          // eslint-disable-next-line react-hooks/refs -- the ref is handed over, only its actions read it, in handlers
          actions: actionsFor(connection, rel, about, engines, reload, conversation, provision, answering, managed ? { role: managedRole } : null)
        };
        documents.push(doc);
        for (const item of conversation.answers) answers.push({ item, document: doc });
      }
    }
    return { documents, answers, looseNotices, serviceStates };
  }, [connection, reads, readKey, sharedIn, reload, autoDuplicates, managed, managedRole, dupDone, provision]);

  useEffect(() => {
    if (!autoDuplicates || connection == null) return;
    const pending = state.documents
      .map((d) => ({ d, keys: duplicateKeys(d).filter(({ k }) => !dupTried.current.has(k)) }))
      .filter((x) => x.keys.length > 0);
    if (pending.length === 0) return;
    (async () => {
      let answered = false;
      const done: string[] = [];
      for (const { d, keys } of pending) {
        for (const { k } of keys) dupTried.current.add(k);
        let matched = new Set<string>();
        try {
          const res = await cmcConversation.autoMarkDuplicates(connection, d.rel as any, { about: d.about, engines: d.engines });
          if (res != null) { answered = true; matched = new Set(res.candidateIds); }
        } catch (e) {
          console.warn('[conversation] values already in her record not checked:', e);
        }
        // a value found in her record stays "checking" until the conversation read again shows it answered (then it is
        // no longer open, so no longer checked): no step offers it meanwhile
        for (const { k, candidateId } of keys) if (!matched.has(candidateId)) done.push(k);
      }
      setDupDone((prev) => new Set([...prev, ...done]));
      if (answered) reload();
    })();
  }, [autoDuplicates, connection, state.documents, reload]);

  const autoTried = useRef(new Set<string>());
  const auto = opts.autoConfirmIdentity !== false;
  // her other names by value: a list the host rebuilds on each render is the same names
  const otherNames = opts.otherNames ?? null;
  const namesKey = otherNames == null ? '' : JSON.stringify(otherNames.map((o) => [o?.given ?? null, o?.family ?? null, o?.use ?? null]));
  const otherNamesRef = useRef(otherNames);
  useEffect(() => { otherNamesRef.current = otherNames; });
  useEffect(() => {
    if (!auto || connection == null || !HDSProfile.isHooked) return;
    const triedKey = (d: DocumentConversationData): string => `${d.key}|${namesKey}`;
    const pending = state.documents.filter((d) => d.conversation.identity === 'open' && !autoTried.current.has(triedKey(d)));
    if (pending.length === 0) return;
    let profile: { name?: string; surname?: string; dateOfBirth?: string; otherNames?: Array<{ given?: string; family?: string; use?: string }> };
    try { profile = { ...(HDSProfile.getAll() as typeof profile) }; } catch { return; }
    if (otherNamesRef.current != null) profile.otherNames = otherNamesRef.current.filter((o) => o != null).map(plainName);
    (async () => {
      let answered = false;
      for (const d of pending) {
        autoTried.current.add(triedKey(d));
        try {
          if (await cmcConversation.autoConfirmIdentity(connection, d.rel as any, { about: d.about, profile }) != null) answered = true;
        } catch (e) {
          console.warn('[conversation] profile match not answered:', e);
        }
      }
      if (answered) reload();
    })();
  }, [auto, connection, state.documents, reload, namesKey]);

  // R3, 4.26.0: a proposed document none of whose fields still waits on the document (she set them) settles itself
  const settleTried = useRef(new Set<string>());
  useEffect(() => {
    if (connection == null) return;
    const pending = state.documents.filter((d) => d.document != null && (d.conversation.proposedDocuments ?? []).some((pd) => {
      const key = `${d.key}|${pd.item.id}:${pd.item.modified}`;
      return pd.state === 'open' && !settleTried.current.has(key) && cmcConversation.documentProposalRefusal(pd, d.document, d.conversation) === 'nothing-pending';
    }));
    if (pending.length === 0) return;
    (async () => {
      let answered = false;
      for (const d of pending) {
        for (const pd of d.conversation.proposedDocuments) settleTried.current.add(`${d.key}|${pd.item.id}:${pd.item.modified}`);
        try {
          if ((await cmcConversation.autoSettleProposedDocuments(connection, d.rel as any, { about: d.about })).length > 0) answered = true;
        } catch (e) {
          console.warn('[conversation] proposed document not settled:', e);
        }
      }
      if (answered) reload();
    })();
  }, [connection, state.documents, reload]);

  // her notes (answer.note, 4.26.0) removed once a `done` of the contact is later, whatever follows it (shared again, on hold),
  // or 24 h after on not-mine or an unshared document
  const notesTried = useRef(new Set<string>());
  useEffect(() => {
    if (connection == null || reads == null) return;
    const work: Array<{ rel: ConversationRel; about: string; unshared: boolean; ids: string[] }> = [];
    for (const { rel, alerts, items, streamIds } of reads.list) {
      for (const about of new Set(items.map((i) => i.about))) {
        const conv = cmcConversation.conversationOf(items, about);
        if (!conv.answers.some((a) => typeof a.content.note === 'string')) continue;
        // a document not read this time may still be one the grant reads: not taken for unshared
        const unshared = streamIds[about] !== undefined && !grantReads(rel, streamIds[about]) && !(sharedIn.get(rel.localCollectorStreamId ?? '')?.has(about) ?? false);
        const due = cmcConversation.notesToRemove(conv, cmcConversation.latestDoneOf(alerts, about), { unshared, current: cmcConversation.taskStatusOf(alerts, about) }).map((a) => a.id).filter((id) => !notesTried.current.has(id));
        if (due.length > 0) work.push({ rel, about, unshared, ids: due });
      }
    }
    if (work.length === 0) return;
    (async () => {
      for (const w of work) {
        for (const id of w.ids) notesTried.current.add(id);
        try {
          await cmcConversation.removeNotes(connection, w.rel as any, { about: w.about, unshared: w.unshared });
        } catch (e) {
          console.warn('[conversation] notes not removed:', e);
        }
      }
    })();
  }, [connection, reads, sharedIn]);

  return { ...state, failed, reload };
}

/** The model stream of an item, null when the model does not know it */
function itemStreamOf (itemKey: unknown): string | null {
  if (typeof itemKey !== 'string') return null;
  try {
    return getHDSModel().itemsDefs.forKey(itemKey, false)?.data.streamId ?? null;
  } catch {
    return null;
  }
}

/**
 * Her answers for one document, through hds-lib (it writes the values, then the answer and its alert). The streams of
 * the items a confirmation or a correction writes are created first: hds-lib writes on the item's stream and an
 * account that never used the item has none.
 */
function actionsFor (
  connection: Pryv.Connection, rel: ConversationRel, about: string, engines: string[], reload: () => void,
  conversation: DocumentConversation, provision: (streamIds: string[]) => Promise<void>, answering: { current: Promise<unknown> },
  managed: { role: string | null } | null = null
): ConversationActions {
  const provisionFor = async (itemKeys: unknown[]): Promise<void> => {
    const ids = [...new Set(itemKeys.map(itemStreamOf).filter((s): s is string => s != null))];
    if (ids.length > 0) await provision(ids);
  };
  const proposedKeys = (candidateIds: string[]) => conversation.proposedValues
    .filter((p) => candidateIds.includes(p.candidateId))
    .map((p) => p.item.content.proposal?.itemKey);
  // one answer at a time: the next step may show, and be answered, while the last one is still being written
  const call = (fn: () => Promise<unknown>): Promise<ConversationOutcome> => {
    const result = answering.current.then(() => answerNow(fn));
    answering.current = result.catch(() => {});
    return result;
  };
  const answerNow = async (fn: () => Promise<unknown>): Promise<ConversationOutcome> => {
    try {
      return { ok: true, refused: refusedOf(await fn()) };
    } catch (e) {
      const reason = reasonOf(e);
      // written, not announced: the contact finds the answer on her sent child when it reads the document again
      if (reason === 'alert-not-posted') return { ok: true, refused: refusedOf((e as { innerObject?: unknown } | null)?.innerObject) };
      console.warn('[conversation] answer failed:', e);
      return { ok: false, reason };
    } finally {
      reload();
    }
  };
  const r = rel as any;
  const noted = (note?: string): { note?: string } => (note != null && note !== '' ? { note } : {});
  // 0.88.0 (hds-lib 2.122.0): the stamps her screen showed, passed only when there are some
  const shown = (stampsShown?: string[]): { stampsShown?: string[] } => (stampsShown != null && stampsShown.length > 0 ? { stampsShown } : {});
  const refusedManaged = async (): Promise<ConversationOutcome> => ({ ok: false, reason: 'managed-session' });
  // hds-lib 2.92.0 (data-model 4.63.0): a delegate's values carry the role it declared
  const acting = managed?.role != null ? { actingAs: { role: managed.role } } : {};
  const base: ConversationActions = {
    confirm: async (candidateIds, shownAt, note, stampsShown) => notAnswered(await call(async () => {
      await provisionFor(proposedKeys(candidateIds));
      return await cmcConversation.acceptProposedValues(connection, r, { about, decisions: candidateIds.map((candidateId) => ({ candidateId, action: 'confirm' as const })), shownAt, engines, ...noted(note), ...acting, ...shown(stampsShown) } as any);
    })),
    correct: (candidateId, correction, shownAt, note, stampsShown) => call(async () => {
      await provisionFor([correction.itemKey]);
      return await cmcConversation.acceptProposedValues(connection, r, { about, decisions: [{ candidateId, action: 'correct', correction }], shownAt, engines, ...noted(note), ...acting, ...shown(stampsShown) } as any);
    }),
    dismiss: (candidateIds, action, shownAt, note) => call(() => cmcConversation.answerProposedValues(connection, r, { about, candidateIds, action, shownAt, ...noted(note) })),
    answer: (questionId, a, shownAt, note) => call(() => cmcConversation.answerQuestion(connection, r, { questionId, ...a, shownAt, ...noted(note) })),
    confirmDocument: (candidateId, correction, shownAt, note, filing) => call(() => cmcConversation.acceptProposedDocument(connection, r, { about, candidateId, shownAt, ...(correction != null ? { correction } : {}), ...noted(note), ...(filing != null ? { file: true } : {}) })),
    skipDocument: (candidateId, shownAt, note) => call(() => cmcConversation.skipProposedDocument(connection, r, { about, candidateId, shownAt, ...noted(note) }))
  };
  if (managed == null) return base;
  // a delegate never removes her values: `not-mine` deletes those written from the document (hds-lib refuses it too)
  const written = conversation.answers.some((a) => (a.content.written ?? []).some((w: any) => typeof w?.eventId === 'string'));
  const managedActions: ConversationActions = {
    ...base,
    answer: (questionId, a, shownAt, note) => (a as { action?: string }).action === 'not-mine' && written
      ? Promise.resolve({ ok: false, reason: 'delegate-not-mine' })
      : base.answer(questionId, a, shownAt, note),
    managed: { role: managed.role }
  };
  return managed.role != null ? managedActions : { ...managedActions, confirm: refusedManaged, correct: refusedManaged, canConfirm: false };
}
