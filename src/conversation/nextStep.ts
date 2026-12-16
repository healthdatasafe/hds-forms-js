import { cmcConversation } from 'hds-lib';
import type { ConversationItem, DocumentConversation, ProposedValueView, QuestionView } from 'hds-lib';
import { alreadyInRecord, batchCandidates, isWritten, rowBlock, undatedTwinsOf, type RowBlock, type RowBlockOptions } from './rowBlock';
import { notRead, notVisible, tx } from './labels';
import { ON_HOLD } from './workInProgress';

/**
 * One step of a conversation shown one by one, as a chat (perki: "the questions should appear like if I was chatting
 * with someone, one by one, with proposals of action I can just click"): what the person answers next about one
 * document. A pure function of the document's conversation (her answers live on her `sent` child, so leaving and coming
 * back shows the same step). `key` changes when what the step shows changes (ids and `modified`).
 */
export type ConversationStep =
  /** `last`: a question about the proposed document, and nothing else would wait for her once it is answered */
  | { kind: 'question'; key: string; question: QuestionView; about: ProposedValueView | null; last?: boolean }
  /**
   * A proposed document (4.26.0): the document's date and kind, `pending` the fields still waiting on it; `last`: nothing
   * else would wait for her once it is answered ("One last thing about this document.")
   */
  | { kind: 'document'; key: string; proposed: ProposedDocumentView; pending: DocumentField[]; last?: boolean }
  | { kind: 'value'; key: string; value: ProposedValueView }
  /** 0.87.0 (data-model 4.77.0, D110): one box the document marks unsure, its asks (hds-lib `askBoxOf`), on their own card */
  | { kind: 'ask'; key: string; values: ProposedValueView[] }
  | { kind: 'batch'; key: string; values: ProposedValueView[] }
  | {
    kind: 'summary';
    key: string;
    keptAside: ProposedValueView[];
    waiting: Array<{ value: ProposedValueView; block: RowBlock }>;
    skipped: ProposedValueView[];
    unanswerable: QuestionView[];
    /** Values her record already holds ("Add anyway" adds one; the contact deletes them once its work is done) */
    alreadyInRecord: ProposedValueView[];
  };

export interface StepOptions extends RowBlockOptions {
  /** The fewest values read clearly that make a batch step (default 3); `Infinity`: strictly one by one */
  batchMin?: number;
  /** She chose "One by one" on the batch step: it is not offered again */
  batchDeclined?: boolean;
  /** She closed the summary: no step until something new comes */
  summaryAcknowledged?: boolean;
  /** "Review the ones set aside": values she set aside ("Later", or answered `skip`) come back as steps */
  includeSkipped?: boolean;
  /**
   * The candidates she set aside with "Later": nothing is written (an answer `skip` would let the contact delete the
   * value once its work is `done`, R10), so the value stays open and the contact waits; it comes back from the summary.
   */
  deferred?: readonly string[];
  /**
   * The document event (`about`), to know which of its fields still wait (`hdsDocumentPending`, 4.26.0): without it, no
   * proposed document is a step
   */
  document?: { type?: string; trashed?: boolean; time?: number; content?: any; clientData?: Record<string, any> } | null;
  /**
   * Only what holds up the contact's work: `is-this-yours`, the document's `which-date`, the days of its rows, columns
   * and pages; null when none waits (`nextStepAcross`)
   */
  gatingOnly?: boolean;
}

type ProposedDocumentView = cmcConversation.ProposedDocumentView;
type DocumentField = cmcConversation.DocumentField;
const DOCUMENT_CODES = new Set(['which-document-kind', 'which-document-date']);

const SETTLED = new Set(['awaiting-answers', 'done']);
const LINE_STATUSES = new Set(['kept-aside', 'unmapped']);
const VALUE_ACTIONS = new Set(['correct', 'skip', 'duplicate', 'request-item']);
const itemKey = (i: { id: string; modified: number }): string => `${i.id}:${i.modified}`;

/** Items in the order of the document: page, then the box of a dated grid (never from where a tilted page puts it), else the line's top */
/** The questions asking the day of a part of the document: a grid's row, a column, a page (4.49.0, a string until hds-lib 2.84.0) */
const ROW_DATE_CODES = new Set(['which-row-date', 'which-column-date', 'which-page-date']);

function byPlace (x: ConversationItem, y: ConversationItem): number {
  const pos = (item: ConversationItem): number[] => {
    const c = item.content;
    const a = c.anchor ?? c.context?.anchor;
    const grid = c.grid ?? c.context?.grid;
    const page = typeof a?.page === 'number' ? a.page : Number.MAX_SAFE_INTEGER;
    if (grid != null) return [page, grid.row, grid.column, item.created];
    const top = Array.isArray(a?.bbox) && typeof a.bbox[1] === 'number' ? a.bbox[1] : Number.MAX_SAFE_INTEGER;
    return [page, top, 0, item.created];
  };
  const [a, b] = [pos(x), pos(y)];
  return a.map((v, i) => v - b[i]).find((d) => d !== 0) ?? 0;
}

/** Values in the order the document prints them: page, then the line's top; without an anchor, as they came */
export function documentOrder (values: ProposedValueView[]): ProposedValueView[] {
  return [...values].sort((x, y) => byPlace(x.item, y.item));
}

const openQuestion = (q: QuestionView, includeSkipped: boolean): boolean => q.answerable && (q.state === 'open' || (includeSkipped && q.state === 'skipped'));

/**
 * While the contact works on the row she just dated (it proposes that row's values), the next row, column or page still
 * waiting for her day stays her step (B-2026-11-27-28: the card left the thread until the values arrived). Only once she
 * dated one: before that, the contact may still be writing its first read.
 */
function dayWhileWorking (conv: DocumentConversation, includeSkipped: boolean): ConversationStep | null {
  if (conv.identity === 'open') return null;
  const days = conv.questions.filter((q) => ROW_DATE_CODES.has(q.code));
  if (!days.some((q) => q.state === 'answered')) return null;
  const next = days.filter((q) => openQuestion(q, includeSkipped)).sort((x, y) => byPlace(x.item, y.item))[0];
  return next != null ? { kind: 'question', key: itemKey(next.item), question: next, about: null } : null;
}

/**
 * The next step about one document, or null when nothing waits for her (or the contact still works, apart from the
 * next day to give once she dated a row, or the document is not hers). In order: `is-this-yours` (nothing is written before it, R3); the document's `which-date`, or the
 * `which-row-date` of each row of a dated grid; the questions
 * about one value (a `choose` brings a re-proposal while she goes on); 0.87.0, each box the document marks unsure (`ask`,
 * one box per step, never in a batch); the values to `check`; the values read clearly,
 * offered first as one batch (`batchMin`; never a value to check, never one asked about), then one by one; then one
 * summary of what she cannot answer here (kept aside, waiting for the contact, set aside, a question this version
 * cannot answer). Answered, written and replaced values are never a step.
 */
export function nextStep (conv: DocumentConversation, engines: readonly string[], opts: StepOptions = {}): ConversationStep | null {
  if (conv.identity === 'not-mine') return null;
  // on hold (4.33.0), maybe after `done`: a proposed date and kind stays answerable (it does not hold up the work), no more
  const held = opts.status === ON_HOLD;
  const includeSkipped = opts.includeSkipped === true;
  if (opts.status !== undefined && !SETTLED.has(opts.status ?? '') && !held) return dayWhileWorking(conv, includeSkipped);
  if (held && conv.identity === 'open') return null;
  const blockOpts: RowBlockOptions = opts.status !== undefined ? { status: opts.status } : {};
  const pvOf = (candidateId: unknown): ProposedValueView | null => conv.proposedValues.find((p) => p.candidateId === candidateId) ?? null;
  const question = (q: QuestionView): ConversationStep => ({ kind: 'question', key: itemKey(q.item), question: q, about: pvOf(q.item.content.candidateId) });

  const identity = conv.questions.find((q) => q.code === 'is-this-yours' && openQuestion(q, includeSkipped));
  if (identity != null) return held ? null : question(identity);
  // a dated grid (4.36.0): the day of a box of each row, top to bottom; the contact proposes the row's values after it
  // a table read per column on a picture (4.39.0): the day of each column, left to right, the same way
  // a document dated per page (4.49.0): the day of each page, in page order
  const dates = (): ConversationStep | null => {
    const documentDate = conv.questions.find((q) => q.code === 'which-date' && q.item.content.candidateId == null && openQuestion(q, includeSkipped));
    if (documentDate != null) return question(documentDate);
    const rowDates = conv.questions.filter((q) => ROW_DATE_CODES.has(q.code) && openQuestion(q, includeSkipped)).sort((x, y) => byPlace(x.item, y.item));
    return rowDates.length > 0 ? question(rowDates[0]) : null;
  };
  // a proposed date and kind does not hold up the work (on hold, it stays answerable): not gating
  if (opts.gatingOnly === true) return held ? null : dates();
  const deferred = new Set(includeSkipped ? [] : opts.deferred ?? []);
  // the document itself (4.26.0): its kind and date asked, then the contact's proposal of both
  const proposed = (conv.proposedDocuments ?? []).find((pd) => !deferred.has(pd.candidateId) &&
    (pd.state === 'open' || (includeSkipped && pd.state === 'skipped')) && cmcConversation.documentProposalRefusal(pd, opts.document, conv) == null);
  const docQuestion = conv.questions.find((q) => DOCUMENT_CODES.has(q.code) && openQuestion(q, includeSkipped) &&
    (proposed == null || q.item.content.candidateId === proposed.candidateId));
  // the proposal set aside, nothing else (or only the summary) would wait: it is the last thing (provisional, Fable, D64)
  const lastFor = (candidateId: string): boolean => {
    const rest = nextStep(conv, engines, { ...opts, includeSkipped: false, deferred: [...(opts.deferred ?? []), candidateId] });
    return rest == null || rest.kind === 'summary';
  };
  if (docQuestion != null && proposed != null) {
    return { kind: 'question', key: itemKey(docQuestion.item), question: docQuestion, about: null, ...(lastFor(proposed.candidateId) ? { last: true } : {}) };
  }
  if (proposed != null) {
    const pending = cmcConversation.pendingFieldsOf(opts.document);
    return { kind: 'document', key: itemKey(proposed.item), proposed, pending, ...(lastFor(proposed.candidateId) ? { last: true } : {}) };
  }
  if (held) return null;
  const dated = dates();
  if (dated != null) return dated;
  const aboutValues = conv.questions.filter((q) => q.item.content.candidateId != null && !DOCUMENT_CODES.has(q.code) && openQuestion(q, includeSkipped));
  if (aboutValues.length > 0) {
    const order = documentOrder(conv.proposedValues).map((p) => p.candidateId);
    aboutValues.sort((a, b) => order.indexOf(a.item.content.candidateId) - order.indexOf(b.item.content.candidateId));
    return question(aboutValues[0]);
  }

  // 0.87.1: never the undated twin of a box proposed again on its day
  const twins = undatedTwinsOf(conv);
  const values = documentOrder(conv.proposedValues.filter((pv) => pv.state !== 'replaced' && !isWritten(conv, pv) && !twins.has(pv.candidateId)));
  // 0.87.0 (4.77.0): a box the document marks unsure, after its row's day, before the values to check; never in a batch.
  // With a reading: once it has its day and her app could confirm it alone (hds-lib `proposalRefusal` with `ask`); without
  // one (its readings disagree): always, she enters what it says or answers Not sure
  const askAnswerable = (pv: ProposedValueView): boolean => {
    if (!cmcConversation.isAsk(pv.item.content) || cmcConversation.isUndatedGridValue(pv.item.content)) return false;
    const refusal = cmcConversation.proposalRefusal(pv, engines, { ask: true });
    return refusal == null || refusal === 'no-proposal';
  };
  const askNow = (pv: ProposedValueView): boolean => !deferred.has(pv.candidateId) && conv.identity !== 'open' &&
    (pv.state === 'open' || (includeSkipped && pv.state === 'skipped')) && askAnswerable(pv);
  const ask = values.find(askNow);
  if (ask != null) {
    const box = documentOrder(cmcConversation.askBoxOf(conv, ask).filter(askNow));
    return { kind: 'ask', key: 'ask:' + box.map((pv) => itemKey(pv.item)).join(','), values: box };
  }
  const askable = (pv: ProposedValueView): boolean => !deferred.has(pv.candidateId) &&
    (pv.state === 'open' || (includeSkipped && pv.state === 'skipped')) && rowBlock(conv, pv, engines, blockOpts) == null;
  const check = values.find((pv) => pv.item.content.status === 'check' && askable(pv));
  if (check != null) return { kind: 'value', key: itemKey(check.item), value: check };

  const clear = values.filter((pv) => pv.item.content.status === 'clear' && askable(pv));
  if (opts.batchDeclined !== true && clear.length >= (opts.batchMin ?? 3)) {
    const batch = documentOrder(batchCandidates(conv, engines, blockOpts).filter((pv) => clear.includes(pv)));
    if (batch.length >= (opts.batchMin ?? 3)) {
      return { kind: 'batch', key: 'batch:' + batch.map((pv) => itemKey(pv.item)).join(','), values: batch };
    }
  }
  if (clear.length > 0) return { kind: 'value', key: itemKey(clear[0].item), value: clear[0] };

  if (opts.summaryAcknowledged === true) return null;
  // 0.96.0 (4.93.0): a box outside the photo is no line kept aside: it is no value, her chart shows its day (skip only)
  const keptAside = values.filter((pv) => pv.state === 'open' && LINE_STATUSES.has(pv.item.content.status) && !notVisible(pv.item.content));
  const waiting: Array<{ value: ProposedValueView; block: RowBlock }> = [];
  for (const pv of values) {
    if (pv.state !== 'open' || LINE_STATUSES.has(pv.item.content.status) || notVisible(pv.item.content) || askAnswerable(pv)) continue;
    const block = rowBlock(conv, pv, engines, blockOpts);
    if (block != null) waiting.push({ value: pv, block });
  }
  const skipped = includeSkipped
    ? []
    : values.filter((pv) => (pv.state === 'skipped' || (pv.state === 'open' && deferred.has(pv.candidateId))) &&
      (rowBlock(conv, pv, engines, blockOpts) == null || askAnswerable(pv)));
  const unanswerable = conv.questions.filter((q) => !q.answerable && q.state === 'open');
  const inRecord = documentOrder(alreadyInRecord(conv));
  if (keptAside.length + waiting.length + skipped.length + unanswerable.length + inRecord.length === 0) return null;
  const ids = [...keptAside, ...waiting.map((w) => w.value), ...skipped, ...inRecord].map((pv) => itemKey(pv.item)).concat(unanswerable.map((q) => itemKey(q.item)));
  return { kind: 'summary', key: 'summary:' + ids.join(','), keptAside, waiting, skipped, unanswerable, alreadyInRecord: inRecord };
}

/** One document for `nextStepAcross`: its conversation, the engines vouched for it, its `nextStep` options */
export interface StepDocument {
  conversation: DocumentConversation;
  engines: readonly string[];
  opts?: StepOptions;
  /**
   * Her app still checks which of its values her record holds (`DocumentConversationData.checking`): no value of it is
   * offered meanwhile, but what holds up the work is (B-2026-11-27-28: the next row's day left the thread each time a
   * row's values arrived)
   */
  checking?: boolean;
}

/**
 * The step she answers next across several documents, in thread order (oldest first): what holds up the contact's work
 * comes first, whichever document it is about (B-2026-11-27-29, provisional, Fable, D64: with two documents shared, the
 * second's `is-this-yours` and row days waited behind the first's values). In order: the first `is-this-yours`; else the
 * first document's date or row, column or page day (also while her app checks a document's values against her record);
 * else the first document with a step, never one still `checking`; a summary only when none has one, the latest
 * document's. `index` is the document's place in `docs`.
 */
export function nextStepAcross (docs: readonly StepDocument[]): { index: number; step: ConversationStep } | null {
  const gating = docs.map((d) => nextStep(d.conversation, d.engines, { ...d.opts, gatingOnly: true }));
  const identity = gating.findIndex((s) => s?.kind === 'question' && s.question.code === 'is-this-yours');
  if (identity >= 0) return { index: identity, step: gating[identity]! };
  const dated = gating.findIndex((s) => s != null);
  if (dated >= 0) return { index: dated, step: gating[dated]! };
  let summary: { index: number; step: ConversationStep } | null = null;
  for (let index = 0; index < docs.length; index++) {
    if (docs[index].checking === true) continue;
    const step = nextStep(docs[index].conversation, docs[index].engines, docs[index].opts);
    if (step == null) continue;
    if (step.kind !== 'summary') return { index, step };
    summary = { index, step };
  }
  return summary;
}

/**
 * Where one document's conversation stands, for "75 values so far · 5 questions to answer · 2 answered" (derived, never
 * from the contact's `counts`, which also count the values of rows not dated yet: one total per document, B-2026-11-27-8)
 */
export interface ConversationProgress {
  /** the values read: a box with writing that was not read (`notRead`) is not one, it keeps its own line (D64) */
  values: number;
  /** every question about the document's values, answered or not */
  questions: number;
  /** the questions she can still answer here (open and answerable); absent: `questions` is shown as before */
  openQuestions?: number;
  answered: number;
  /** values waiting for the contact (a re-proposal after her choice) */
  waitingOnContact: number;
  keptAside: number;
  /** values her record already holds (not counted in `answered`) */
  alreadyInRecord: number;
  /** the rows, columns and pages still waiting for her day: their values come after (the contact proposes them then) */
  toDate?: { rows: number; columns: number; pages: number };
}

const toDateTotal = (p: ConversationProgress): number => p.toDate != null ? p.toDate.rows + p.toDate.columns + p.toDate.pages : 0;

/** "75 values so far · 5 questions to answer · 2 answered", each part left out when zero */
export function progressText (p: ConversationProgress): string {
  const parts: string[] = [];
  const soFar = toDateTotal(p) > 0;
  if (p.values > 0) {
    if (soFar) parts.push(p.values === 1 ? tx('progress.valuesSoFarOne') : tx('progress.valuesSoFar', { n: p.values }));
    else parts.push(p.values === 1 ? tx('progress.valuesOne') : tx('progress.values', { n: p.values }));
  }
  if (p.openQuestions != null) {
    if (p.openQuestions > 0) parts.push(p.openQuestions === 1 ? tx('progress.questionsLeftOne') : tx('progress.questionsLeft', { n: p.openQuestions }));
  } else if (p.questions > 0) parts.push(p.questions === 1 ? tx('progress.questionsOne') : tx('progress.questions', { n: p.questions }));
  if (p.answered > 0) parts.push(tx('progress.answered', { n: p.answered }));
  if (p.alreadyInRecord > 0) parts.push(p.alreadyInRecord === 1 ? tx('progress.inRecordOne') : tx('progress.inRecord', { n: p.alreadyInRecord }));
  return parts.join(' · ');
}

/** "4 rows to date first: their values come after.", or '' when nothing waits for a day */
export function toDateText (p: ConversationProgress): string {
  if (p.toDate == null) return '';
  const { rows, columns, pages } = p.toDate;
  const parts: string[] = [];
  if (rows > 0) parts.push(rows === 1 ? tx('progress.rowsToDateOne') : tx('progress.rowsToDate', { n: rows }));
  if (columns > 0) parts.push(columns === 1 ? tx('progress.columnsToDateOne') : tx('progress.columnsToDate', { n: columns }));
  if (pages > 0) parts.push(pages === 1 ? tx('progress.pagesToDateOne') : tx('progress.pagesToDate', { n: pages }));
  return parts.join(' ');
}

/**
 * Counted over the document's candidates, also those the contact deleted once its work was done (R10): her answers on
 * her `sent` child still name them, so "28 values" stays 28 after the clean-up.
 */
export function conversationProgress (conv: DocumentConversation, engines: readonly string[], opts: RowBlockOptions = {}): ConversationProgress {
  const present = new Map(conv.proposedValues.filter((pv) => pv.state !== 'replaced').map((pv) => [pv.candidateId, pv]));
  const answeredBy = new Map<string, string>();
  const duplicates = new Set<string>();
  const documentCandidates = new Set((conv.proposedDocuments ?? []).map((pd) => pd.candidateId));
  for (const a of conv.answers) {
    const ids: unknown = a.content.candidateIds;
    if (!Array.isArray(ids)) continue;
    // only her answers on the values themselves; an answer to a question about one (`choose`, a date) settles no value,
    // nor one about the document itself (a proposed document: `applied`, `basis: not-pending`, or its candidate)
    if (Array.isArray(a.content.applied) || a.content.basis === 'not-pending') continue;
    if ((ids as unknown[]).some((id) => documentCandidates.has(id as string))) continue;
    const onValues = VALUE_ACTIONS.has(String(a.content.action)) || (a.content.action === 'confirm' && Array.isArray(a.content.written));
    if (!onValues) continue;
    for (const id of ids) {
      if (typeof id !== 'string') continue;
      answeredBy.set(id, String(a.content.action));
      if (a.content.action === 'duplicate') duplicates.add(id);
    }
  }
  const written = new Set(Object.keys(conv.writtenCandidates ?? {}));
  for (const pv of present.values()) {
    if (pv.state === 'duplicate') duplicates.add(pv.candidateId);
    if (isWritten(conv, pv)) written.add(pv.candidateId);
  }
  for (const id of written) duplicates.delete(id);
  // a value re-proposed under a new candidate counts once: its replaced candidate (named by her answer about it) not
  const replaced = new Set(conv.proposedValues.filter((pv) => pv.state === 'replaced' && !present.has(pv.candidateId)).map((pv) => pv.candidateId));
  // a box with writing that was not read is no value: it has its own line ("6 boxes with writing were not read"), and
  // "88 values" is the number of "88 results read on this picture" (D64)
  // 0.87.0 (4.77.0): nor a box marked unsure whose readings disagree (no proposal: the contact's `notRead`)
  // 0.96.0 (4.93.0): nor a box outside the photo (`not-visible`): in no count, neither of values nor of "not read"
  const unread = new Set(conv.proposedValues.filter((pv) => notRead(pv.item.content) || notVisible(pv.item.content) || (cmcConversation.isAsk(pv.item.content) && pv.item.content.proposal == null)).map((pv) => pv.candidateId));
  // 0.87.1: a box proposed again on its day counts once (its undated twin not)
  const twins = undatedTwinsOf(conv);
  const candidates = new Set([...present.keys(), ...answeredBy.keys(), ...written].filter((id) => !replaced.has(id) && !unread.has(id) && !twins.has(id)));
  let answered = 0;
  let waitingOnContact = 0;
  let keptAside = 0;
  for (const id of candidates) {
    if (duplicates.has(id)) continue;
    if (written.has(id)) { answered += 1; continue; }
    const pv = present.get(id);
    if (pv == null) { if (answeredBy.has(id) && answeredBy.get(id) !== 'skip') answered += 1; continue; }
    if (pv.state !== 'open' && pv.state !== 'skipped') answered += 1;
    else if (LINE_STATUSES.has(pv.item.content.status)) keptAside += 1;
    else if (rowBlock(conv, pv, engines, opts) === 'awaiting-reproposal') waitingOnContact += 1;
  }
  // the document's own questions (its kind, its date) are not about its values: as the contact's `counts`, left out
  const questions = conv.questions.filter((q) => !DOCUMENT_CODES.has(q.code));
  answered += questions.filter((q) => q.state === 'answered').length;
  const open = questions.filter((q) => openQuestion(q, false));
  const openCode = (code: string): number => open.filter((q) => q.code === code).length;
  const toDate = { rows: openCode('which-row-date'), columns: openCode('which-column-date'), pages: openCode('which-page-date') };
  return { values: candidates.size, questions: questions.length, openQuestions: open.length, answered, waitingOnContact, keptAside, alreadyInRecord: duplicates.size, toDate };
}
