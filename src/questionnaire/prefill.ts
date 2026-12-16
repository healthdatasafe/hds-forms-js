/**
 * Plan 71 Phase C — questionnaire prefill.
 *
 * Walk a `questionnaire/request-v1` payload, query Pryv per-question with the
 * declared temporal scope, and return an `AnswerEntry` map suitable for
 * seeding HDSQuestionnaireForm's `initialAnswers`.
 *
 * Storage-shape note: Pryv's `content` / `clientData` path grammar
 * (`[a-zA-Z0-9_:-]+(\.[a-zA-Z0-9_:-]+)*`) excludes array indices and
 * wildcards. Items whose content carries arrays of coded objects
 * (e.g. `medication/coded-v1`'s `drug.codes[]`) can't be filtered directly
 * via server-side content queries — the prefill returns candidate events
 * (eventType + temporal scope filter) and the caller applies
 * params-matching client-side via the `matchEvent` callback. When the
 * underlying storage shape supports direct content queries (scalar paths or
 * keyed objects per Pryv §7), a future optimization can swap the bulk
 * fetch for `Connection.getLatestByContent`.
 *
 * Per-pregnancy / per-context isolation (Plan 53 D3): pass the relevant
 * context substreamIds via `baseStreams`.
 */

import { getHDSModel, appTemplates } from 'hds-lib';

type QuestionDef = appTemplates.QuestionDef;
type QuestionScope = appTemplates.QuestionScope;
type AnswerEntry = appTemplates.AnswerEntry;
type QuestionnaireRequestContent = appTemplates.QuestionnaireRequestContent;

/** Minimal Pryv Connection surface the prefill helpers need. */
export interface PryvConnectionLike {
  // A pryv `Connection` fits as is: its `get` resolves `Object | Object[]`, and `get('events', params)` gives
  // `{ events: [...] }`, read below. Typed as loose as pryv's so apps need no cast (B-2026-10-26-27).
  get: (path: 'events', queryParams: Record<string, unknown>) => Promise<unknown>;
}

export interface PryvEvent {
  id: string;
  type: string;
  streamIds?: string[];
  time?: number;
  content?: unknown;
  clientData?: Record<string, unknown>;
}

export interface QuestionMatchContext {
  questionKey: string;
  question: QuestionDef;
  candidates: PryvEvent[];
}

export type MatchEventFn = (event: PryvEvent, question: QuestionDef) => boolean;

export type ResolveEventTypeFn = (question: QuestionDef) => string | string[] | null;

export interface PrefillOptions {
  /** Pryv connection used for the lookup. */
  connection: PryvConnectionLike;
  /** The instantiated questionnaire (request event content). */
  request: QuestionnaireRequestContent;
  /**
   * Base streamIds to scope the lookup. For per-pregnancy questionnaires
   * (Plan 53 D3) pass the per-pregnancy descendant streamIds.
   */
  baseStreams?: string[];
  /**
   * Optional client-side filter applied to each candidate event. Use this to
   * narrow the matched set when the underlying content shape can't be
   * server-filtered (e.g. arrays of codes). Default: accept all candidates.
   */
  matchEvent?: MatchEventFn;
  /** Cap on candidates fetched per question (default 100, `latest` capped at 1). */
  maxCandidatesPerQuestion?: number;
  /** Override `now` for deterministic tests (UNIX seconds). */
  nowSeconds?: number;
  /**
   * Override the eventType lookup. Defaults to the HDS-model-backed
   * resolveQuestionEventType. Useful in tests or in callers that maintain
   * their own item-key → eventType mapping.
   */
  resolveEventType?: ResolveEventTypeFn;
  /** Override the item streamId lookup used when no `baseStreams` are given (default: the HDS model's item). */
  resolveStreamId?: ResolveStreamIdFn;
}

/**
 * Resolve the eventType(s) the prefill query should target for a given question.
 * Returns null if the referenced item isn't found in the HDS model.
 *
 * Items with `variations.eventType` (e.g. `body-weight` → `mass/kg` | `mass/lb`)
 * return the full list of option values so prefill matches any unit the patient
 * happened to record in.
 */
export function resolveQuestionEventType (question: QuestionDef): string | string[] | null {
  const itemDef = getHDSModel().itemsDefs.forKey(question.itemRef, false);
  if (!itemDef) return null;
  const data: any = itemDef.data;
  if (data?.eventType) return data.eventType;
  const options = data?.variations?.eventType?.options;
  if (Array.isArray(options) && options.length > 0) {
    return options.map((o: { value: string }) => o.value).filter(Boolean);
  }
  return null;
}

export type ResolveStreamIdFn = (question: QuestionDef) => string | null;

/**
 * The streamId of the question's item, used to scope the lookup when the host passes no `baseStreams`: an eventType
 * can be shared by several items (`note/txt`), so the type alone would match another item's events (B-2026-12-16-4).
 * Null when the item or the model is not available.
 */
export function resolveQuestionStreamId (question: QuestionDef): string | null {
  try {
    const streamId = (getHDSModel().itemsDefs.forKey(question.itemRef, false)?.data as any)?.streamId;
    return typeof streamId === 'string' ? streamId : null;
  } catch {
    return null;
  }
}

/**
 * Translate a question's scope into Pryv `events.get` query knobs.
 * Returns `{ fromTime?, sortAscending: false, limit }` — caller merges with
 * stream / type filters.
 */
export function scopeToQueryParams (
  scope: QuestionScope,
  nowSeconds: number,
  cap: number
): Record<string, unknown> {
  const params: Record<string, unknown> = { sortAscending: false };
  if (scope.type === 'ever') {
    params.limit = cap;
    return params;
  }
  // window or latest — both bounded by withinDays
  params.fromTime = nowSeconds - scope.withinDays * 86400;
  params.limit = scope.type === 'latest' ? 1 : cap;
  return params;
}

/**
 * Fetch candidate events for a single question. Returns [] when the
 * referenced item is unknown or the eventType can't be resolved.
 */
export async function fetchCandidatesForQuestion (
  connection: PryvConnectionLike,
  question: QuestionDef,
  baseStreams: string[] | undefined,
  nowSeconds: number,
  maxCandidates: number,
  resolveEventType: ResolveEventTypeFn = resolveQuestionEventType,
  resolveStreamId: ResolveStreamIdFn = resolveQuestionStreamId
): Promise<PryvEvent[]> {
  const eventType = resolveEventType(question);
  if (eventType == null) return [];
  const types = Array.isArray(eventType) ? eventType : [eventType];
  if (types.length === 0) return [];
  const scopeParams = scopeToQueryParams(question.scope, nowSeconds, maxCandidates);
  const params: Record<string, unknown> = {
    types,
    ...scopeParams
  };
  if (baseStreams && baseStreams.length > 0) {
    params.streams = baseStreams;
  } else {
    // no base streams: the item's own stream (and its children), so a shared eventType matches only this item
    const itemStreamId = resolveStreamId(question);
    if (itemStreamId != null) params.streams = [itemStreamId];
  }
  const result = await connection.get('events', params) as { events?: PryvEvent[] } | null;
  return result?.events ?? [];
}

/**
 * Prefill an answer map for the questionnaire by querying Pryv per-question
 * with the declared temporal scope and applying the optional client-side
 * match callback.
 *
 * For each question with at least one matched event, sets:
 *   answers[key] = { status: 'answered', references: [<eventId>, ...] }
 *
 * Questions with no match are left absent (= implicit "not-answered") — the
 * renderer's status radio starts at no selection so the patient can fill in
 * any of the four statuses.
 */
export async function prefillQuestionnaire (opts: PrefillOptions): Promise<Record<string, AnswerEntry>> {
  const {
    connection, request, baseStreams, matchEvent,
    maxCandidatesPerQuestion = 100,
    nowSeconds = Math.floor(Date.now() / 1000),
    resolveEventType,
    resolveStreamId
  } = opts;
  const entries = Object.entries(request.questions);
  // Per-question lookups are independent — fan out in parallel.
  const filled = await Promise.all(entries.map(async ([key, question]): Promise<[string, AnswerEntry] | null> => {
    const candidates = await fetchCandidatesForQuestion(
      connection, question, baseStreams, nowSeconds, maxCandidatesPerQuestion, resolveEventType, resolveStreamId
    );
    const matched = matchEvent
      ? candidates.filter((e) => matchEvent(e, question))
      : candidates;
    if (matched.length === 0) return null;
    return [key, { status: 'answered', references: matched.map((e) => e.id) }];
  }));
  // Object.fromEntries, not `answers[key] = ...`, which drops a key named `__proto__` (B-2026-11-16-21).
  return Object.fromEntries(filled.filter((e): e is [string, AnswerEntry] => e != null));
}
