import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readerQuota } from 'hds-lib';
import type { ConversationAlert, ReaderQuotaState, FetchedReaderQuota } from 'hds-lib';

/** What a connection to her account is, for her month and a pause (a `pryv.Connection` of hers fits) */
type ManagedConnection = Parameters<typeof readerQuota.fromManaged>[0];

export interface ReaderQuotaSources {
  /**
   * The latest status of each document of the Reader's relationship (`DocumentConversationData.status` of
   * `useDocumentConversations`, that relationship's only, its `gone` documents left out; one taken back is not in its list):
   * a fresh hold for a limit says limited, or paused. Read again as
   * they change; a hold that ends lifts it
   */
  statuses?: ReadonlyArray<ConversationAlert | null | undefined> | null;
  /**
   * What the Reader last said it can be asked (`useDocumentConversations().serviceStates[accessId]`, that relationship's only;
   * data-model 4.75.0): limited, paused or available, said up front and lifted live. A hold said before it counts no more
   */
  service?: ConversationAlert | null;
  /** The documents known to be charts (a professional's checks): a chart held proves nothing of a single page */
  isChart?: (about: string) => boolean;
  /**
   * Her own connection: her month and a pause from her managed store, read when the component shows, when the page comes
   * back to the front, and every 5 minutes. An access that may not read it gives no state
   */
  managed?: ManagedConnection | null;
  /** A session's latest answer: its `quota` */
  envelope?: { quota?: unknown } | null;
  /** The sessions server with an application key (`GET /state`): polled every 30 s while the page is shown */
  server?: { baseUrl: string; key: string; fetch?: typeof fetch } | null;
}

export interface ReaderQuotaResult {
  /** The worst of the sources as it stands now; `unknown` claims nothing and offers everything */
  quota: ReaderQuotaState;
  /** Whether the action is offered now (a PDF always is) */
  allows: (what: 'chart' | 'picture' | 'pdf') => boolean;
  /** Reads the managed store and the server again now */
  refresh: () => void;
}

/** How often her managed store is read again while it is used, and how long what it said is trusted (seconds) */
const MANAGED_EVERY_S = 300;
const MANAGED_TRUST_S = 360;
const SERVER_EVERY_S = 30;
const nowS = (): number => Date.now() / 1000;
const shown = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * What the Reader can be asked now (plan 128 phase Q; hds-lib `readerQuota`), so that a host does not offer what would only
 * wait: pass the sources it has, show `ReaderQuotaNotice` in place of what `allows` refuses. Nothing here ever says
 * `available` unless the engine did; with no source, or none that answers, everything is offered and the server decides.
 */
export function useReaderQuota ({ statuses, service, isChart, managed, envelope, server }: ReaderQuotaSources): ReaderQuotaResult {
  const [now, setNow] = useState(nowS);
  const [fromStore, setFromStore] = useState<{ of: ManagedConnection; quota: ReaderQuotaState } | null>(null);
  const [fromServer, setFromServer] = useState<{ of: string; got: FetchedReaderQuota } | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // a state ends by itself (its `until`, its trust): looked at again every 15 s
  const used = statuses != null || service != null || managed != null || envelope?.quota != null || server != null;
  useEffect(() => {
    if (!used) return undefined;
    const id = setInterval(() => setNow(nowS()), 15_000);
    return () => clearInterval(id);
  }, [used]);

  // she comes back to the page: everything is read again
  useEffect(() => {
    if (!used || typeof document === 'undefined') return undefined;
    const back = () => { if (shown()) { setNow(nowS()); refresh(); } };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [used, refresh]);

  useEffect(() => {
    if (managed == null) return undefined;
    let cancelled = false;
    const read = () => {
      if (!shown()) return;
      // never rejects: a store that does not answer is `unknown`
      readerQuota.fromManaged(managed).then((quota) => { if (!cancelled) { setFromStore({ of: managed, quota }); setNow(nowS()); } }).catch(() => {});
    };
    read();
    const id = setInterval(read, MANAGED_EVERY_S * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, [managed, version]);

  const baseUrl = server?.baseUrl ?? null;
  const key = server?.key ?? null;
  // a host may write it inline: never a reason to start the poll again
  const fetchWith = useRef(server?.fetch);
  useEffect(() => { fetchWith.current = server?.fetch; });
  useEffect(() => {
    if (baseUrl == null || key == null) return undefined;
    const of = `${baseUrl} ${key}`;
    let cancelled = false;
    let previous: FetchedReaderQuota | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      let wait = SERVER_EVERY_S;
      if (shown()) {
        const got: FetchedReaderQuota = await readerQuota.fetch({ baseUrl, key, previous, ...(fetchWith.current != null ? { fetch: fetchWith.current } : {}) });
        if (cancelled) return;
        previous = got;
        wait = Math.max(wait, got.retryAfterS ?? 0);
        setFromServer({ of, got });
        setNow(nowS());
      }
      timer = setTimeout(() => { read().catch(() => {}); }, wait * 1000);
    };
    read().catch(() => {});
    return () => { cancelled = true; clearTimeout(timer); };
  }, [baseUrl, key, version]);

  // the session's answer counts from when it came
  const quotaOf = envelope?.quota;
  const [answer, setAnswer] = useState<{ of: unknown; quota: ReaderQuotaState } | null>(null);
  if (quotaOf != null && answer?.of !== quotaOf) setAnswer({ of: quotaOf, quota: readerQuota.fromEnvelope({ quota: quotaOf }) });

  const quota = useMemo(() => {
    const at = Math.floor(now);
    const list: ReaderQuotaState[] = [];
    if (statuses != null || service != null) {
      const alerts = [...(statuses ?? []), service].filter((s): s is ConversationAlert => s != null);
      list.push(readerQuota.fromConversation(alerts, { nowS: at, ...(isChart != null ? { isChart } : {}) }));
    }
    if (managed != null && fromStore?.of === managed) list.push(readerQuota.current(fromStore.quota, { nowS: at, trustS: MANAGED_TRUST_S }));
    if (quotaOf != null && answer != null) list.push(readerQuota.current(answer.quota, { nowS: at }));
    if (baseUrl != null && key != null && fromServer?.of === `${baseUrl} ${key}`) list.push(readerQuota.current(fromServer.got.quota, { nowS: at }));
    return readerQuota.merge(list, { nowS: at });
  }, [now, statuses, service, isChart, managed, fromStore, quotaOf, answer, baseUrl, key, fromServer]);

  return { quota, allows: (what) => readerQuota.allows(quota, what), refresh };
}
