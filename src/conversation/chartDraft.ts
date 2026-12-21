import { cmcConversation, getHDSModel } from 'hds-lib';
import type { CorrectionLike, DocumentConversation, ProposedValueView } from 'hds-lib';
import type { ChartDraftRow, DraftState } from 'hds-feminine-cycle-ui';
import { boxKey, gridRowKey, notRead, notVisible } from './labels';
import { anchorOn, undatedTwinsOf } from './rowBlock';
import { localToday } from './rowDaySuggestion';
import { isStampValue } from './stamps';

/**
 * 0.92.0 (data-model 4.86.0, plan 128 D118): the Creighton "I" (intercourse) a contact proposes, one more part of its box
 * (`fertility-sexual-activity`, content `unspecified`, status `check`), in `candidateIds` with the box's other parts. On a day
 * she has nothing recorded on, the day's answers cover it; on a day she recorded, or one whose record holds an I, it is
 * answered on its own (never Keep mine, Already in my record or Replace of the codes).
 */
export const INTERCOURSE_ITEM_KEY = 'fertility-sexual-activity';

/** A proposed value (its content) that proposes a box's I */
export function isIntercourseValue (content: Record<string, any> | null | undefined): boolean {
  return content?.proposal?.itemKey === INTERCOURSE_ITEM_KEY;
}

/** Where a box or a row is on the document (a proposed value's `anchor`, a question's `context.anchor`) */
export interface ChartAnchor {
  attachmentId?: string;
  eventId?: string;
  page: number;
  bbox?: [number, number, number, number];
}

/** A day of the draft, as the review needs it: its values (`ChartDraft.ref` of hds-feminine-cycle-ui) */
export interface ChartDayRef {
  /** The values read on the box and drawn (open, confirmed or corrected) */
  candidateIds: string[];
  /** The parts of the box not read (`unmapped`, `not-read`), not answered yet */
  notReadIds: string[];
  /**
   * 0.87.0 (data-model 4.77.0, D110): the parts of a box the chart marks unsure (status `ask`), not answered yet: asked on
   * their own card, never in `candidateIds`, so no row's, day's or batch's confirm reaches them
   */
  askIds: string[];
  /**
   * 0.88.0 (data-model 4.78.0, D97): the box's stamp a contact proposed (`fertility-cycles-chart-stamp`, status `check`),
   * drawn (open, confirmed or corrected), never in `candidateIds`: no row's or day's confirm of the codes reaches it. It is
   * confirmed only from what shows it (the row's sticker strip, the day's sticker line), with `stampsShown`. A stamp the box
   * asks (`stamp-differs`) is in `askIds`.
   */
  stampIds: string[];
  /**
   * 0.96.0 (data-model 4.93.0): the box outside the photo (reason `not-visible`), not answered yet: no value, never
   * confirmable (`skip` only), never in `candidateIds`; its day is `not-visible`
   */
  notVisibleIds: string[];
  anchor: ChartAnchor | null;
  attachmentId: string | null;
}

/** A row of the draft: its `which-row-date` question, and where the row is */
export interface ChartRowRef {
  questionId: string | null;
  /** The question's anchor: the box of the row it asks the day of */
  anchor: ChartAnchor | null;
  attachmentId: string | null;
  page: number | null;
  /** The row's number on its page (`grid.row`) */
  row: number;
  /** 0.77.0 (data-model 4.66.0): the row's state (hds-lib `gridRows`); `unasked` when it has no question */
  state: cmcConversation.GridRowState;
  /** 0.77.0: with `day-not-kept`, the day she gave that the contact did not keep (`YYYY-MM-DD`) */
  notKeptDay: string | null;
  /** 0.77.0: the day to pre-fill in the row's question (hds-lib `suggestedRowDays`), never an answer */
  suggestedDay: string | null;
}

/** A proposed value shaped as a record, for the chart: its stream from its item, its value (or her correction's) */
export interface ChartDraftEvent {
  /** Its candidateId */
  id: string;
  streamIds: string[];
  type: string;
  content: any;
  time?: number;
}

export interface ChartDraftOptions {
  /** The stream of an item. Default: the item's stream in the model, else the item key */
  streamOf?: (itemKey: string) => string | null | undefined;
  /**
   * The event her app wrote for a corrected value (`writtenEventId`): its type and content are drawn. Without it, or when
   * it gives nothing, the proposal's are (the day is still `edited`).
   */
  written?: (eventId: string) => { type: string; content?: unknown } | null | undefined;
  /** 0.75.0 (D70): values a professional sent to her (answered `skip` on its side), drawn as values, no longer open */
  sent?: ReadonlySet<string>;
  /**
   * 0.101.0 (B-2026-12-21-4): what a professional typed and sent for a box with no proposal (not read, an ask, outside the
   * photo), by candidate: the `add`s on her corr- child (hds-lib `sentEntries`). Drawn on the box's day as sent values, so
   * the day shows them and can be opened; without it such a day is drawn empty.
   */
  entered?: ReadonlyMap<string, readonly CorrectionLike[]>;
  /** 0.77.0: today in her zone, `YYYY-MM-DD`, for the rows' `suggestedDay`. Default: today on this device */
  today?: string;
  /** 0.77.0: the day of column 1 the host was given for the chart (`YYYY-MM-DD`), pre-filled in the first asked row */
  firstDay?: string | null;
}

/**
 * Where a row is on the paper chart (B-2026-12-14-27): the conversation's document (`about`), the row's attachment and
 * page, its number (`grid.row`). hds-feminine-cycle-ui ≥ 0.26.0 `ChartDraftRow.box`: a day two rows share shows the other
 * row's saved box beside it, never as "recorded otherwise".
 */
export interface ChartDraftRowBox {
  eventId: string;
  attachmentId: string;
  page: number;
  row: number;
}

export interface ConversationChartDraft {
  /**
   * The rows of the grid in document order (page, then row); `id` is `gridRowKey`, `ref` a `ChartRowRef`, `box` its place
   * on the paper when its document, attachment and page are known
   */
  rows: Array<ChartDraftRow<ChartDraftEvent> & { box?: ChartDraftRowBox }>;
  /** Each row's days by their box number (`grid.column`) */
  days: Map<string, Map<number, ChartDayRef>>;
}

/** A box of the draft: its row (`gridRowKey`, the chart's cycle id) and its day (box number, `grid.column`). 0.76.0 (D80) */
export interface ChartSelection {
  cycleId: string;
  day: number;
}

/**
 * The box at a point of the host's own picture (0.76.0, D80, pure): `x`, `y` in the anchor's `bbox` units (percent of the
 * page as displayed, origin top left), on `page` of `attachmentId` (any attachment when left out). The smallest box that
 * holds the point wins; a box with no `bbox` is never hit. Null when none. Build `draft` with the same `sent` as the
 * review (`chartDraftOf(conversation, { sent })`).
 */
export function boxAt (draft: ConversationChartDraft, at: { attachmentId?: string | null; page: number; x: number; y: number }): ChartSelection | null {
  let best: { sel: ChartSelection; area: number } | null = null;
  for (const [cycleId, byDay] of draft.days) {
    for (const [day, ref] of byDay) {
      const a = ref.anchor;
      if (a?.bbox == null || a.page !== at.page) continue;
      if (at.attachmentId != null && (a.attachmentId ?? ref.attachmentId) !== at.attachmentId) continue;
      const [x, y, w, h] = a.bbox;
      if (at.x < x || at.x > x + w || at.y < y || at.y > y + h) continue;
      const area = w * h;
      if (best == null || area < best.area) best = { sel: { cycleId, day }, area };
    }
  }
  return best?.sel ?? null;
}

/**
 * The day of a box of a dated grid, `YYYY-MM-DD` (0.87.0): its proposal's, else her day of its row kept by the contact
 * (hds-lib `gridRows`, `checking` or `dated`) moved to its column; null when it has none yet. For "Enter this day" on a box
 * with nothing proposed (a box the chart marks unsure whose readings disagree).
 */
export function askBoxDay (conv: DocumentConversation, pv: ProposedValueView): string | null {
  const c = pv.item.content;
  if (typeof c.proposal?.time === 'number') return new Date(c.proposal.time * 1000).toISOString().slice(0, 10);
  const row = cmcConversation.gridRows(conv).find((r) => r.values.includes(pv));
  if (row?.day == null || row.askedColumn == null || (row.state !== 'checking' && row.state !== 'dated') || !Number.isInteger(c.grid?.column)) return null;
  return addDays(row.day, c.grid.column - row.askedColumn);
}

function modelStreamOf (itemKey: string): string | null {
  try {
    return getHDSModel().itemsDefs.forKey(itemKey, false)?.data.streamId ?? null;
  } catch {
    return null;
  }
}

/**
 * 0.96.0: hds-feminine-cycle-ui ≥ 0.27.0 `DraftState` (the peer range). Cast so a host still type-checking against an older
 * cycle-ui compiles until it takes 0.27.0 with this version (an older one draws it as an empty draft).
 */
const NOT_VISIBLE = 'not-visible' as string as DraftState;

/** Values drawn: read and not set aside; a box not read only while she has not answered it */
const DRAWN = new Set(['open', 'confirmed', 'corrected']);

/** `day` moved by `n` days, `YYYY-MM-DD` */
function addDays (day: string, n: number): string {
  return new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

/** The key `gridRowKey` gives a row of hds-lib `gridRows` */
function rowKeyOf (r: cmcConversation.GridRow): string {
  return [r.attachmentId ?? '', r.page ?? '', r.row].join(':');
}

/**
 * A dated grid's proposed values as the rows of a chart draft (hds-feminine-cycle-ui `buildCycleChart({ draftRows })`).
 * Pure. A row per page and `grid.row`, a day per box (`grid.column`); a day is `edited` when a value of it was corrected,
 * `incomplete` when part of the box was not read, `unread` when none of it was (0.87.0: or it is asked, `askIds`), 0.96.0
 * `not-visible` when the box is outside the photo (data-model 4.93.0, open), else `draft`. 0.77.0 (data-model 4.66.0):
 * a row is dated from its dated values (`proposal.time`); undated while it has undated values (its day not placed yet);
 * from her kept answer to its `which-row-date` only when it has neither (its boxes not read, after `done`,
 * B-2026-12-01-29). Values skipped, already in her record, asked for or read again are not drawn. Not a dated grid: no
 * rows.
 */
export function chartDraftOf (conv: DocumentConversation, opts: ChartDraftOptions = {}): ConversationChartDraft {
  const days = new Map<string, Map<number, ChartDayRef>>();
  if (!cmcConversation.isDatedGrid(conv)) return { rows: [], days };
  const streamOf = (itemKey: string): string => opts.streamOf?.(itemKey) ?? modelStreamOf(itemKey) ?? itemKey;
  const gridRows = new Map(cmcConversation.gridRows(conv).map((r) => [rowKeyOf(r), r]));
  const suggested = cmcConversation.suggestedRowDays(conv, { today: opts.today ?? localToday(), firstDay: opts.firstDay ?? null });

  interface Box { ref: ChartDayRef; events: ChartDraftEvent[]; edited: boolean }
  /**
   * `last`: the row's last box with a value, whatever its state, so a row is drawn to its end (B-2026-11-27-35); `start`:
   * the day of box 1 from a dated value; `undated`: a value of it waits for the row's day (4.66.0)
   */
  interface Row { key: string; attachmentId: string | null; page: number | null; row: number; order: number; last: number; reach: number; boxes: Map<number, Box>; start: string | null; undated: boolean }
  const rows = new Map<string, Row>();
  const attachments: string[] = [];

  /** `reachOnly`: the box only draws the row on to it (`reach`), never its last box nor its day (0.100.0) */
  const rowOf = (pv: ProposedValueView, reachOnly = false): Row | null => {
    const c = pv.item.content;
    const rowKey = gridRowKey(c);
    const column = c.grid?.column;
    if (rowKey == null || boxKey(c) == null || !Number.isInteger(column) || column < 1 || !Number.isInteger(c.grid?.row)) return null;
    let row = rows.get(rowKey);
    if (row == null) {
      const attachmentId = typeof c.anchor?.attachmentId === 'string' ? c.anchor.attachmentId : null;
      if (!attachments.includes(attachmentId ?? '')) attachments.push(attachmentId ?? '');
      row = { key: rowKey, attachmentId, page: typeof c.anchor?.page === 'number' ? c.anchor.page : null, row: c.grid.row, order: attachments.indexOf(attachmentId ?? ''), last: 0, reach: 0, boxes: new Map(), start: null, undated: false };
      rows.set(rowKey, row);
    }
    if (reachOnly) {
      row.reach = Math.max(row.reach, column);
      return row;
    }
    row.last = Math.max(row.last, column);
    if (pv.state !== 'replaced') {
      if (typeof c.proposal?.time === 'number') row.start ??= addDays(new Date(c.proposal.time * 1000).toISOString().slice(0, 10), 1 - column);
      else if (cmcConversation.isUndatedGridValue(c)) row.undated = true;
    }
    return row;
  };

  const boxOf = (pv: ProposedValueView): Box | null => {
    const row = rowOf(pv);
    if (row == null) return null;
    const c = pv.item.content;
    const column: number = c.grid.column;
    const anchor = anchorOn<ChartAnchor>(c.anchor, conv.about);
    let box = row.boxes.get(column);
    if (box == null) {
      box = { ref: { candidateIds: [], notReadIds: [], askIds: [], stampIds: [], notVisibleIds: [], anchor, attachmentId: anchor?.attachmentId ?? null }, events: [], edited: false };
      row.boxes.set(column, box);
    }
    if (box.ref.anchor == null && anchor != null) box.ref = { ...box.ref, anchor, attachmentId: anchor.attachmentId ?? null };
    return box;
  };

  // 0.101.0 (B-2026-12-21-4): a box typed and sent (no proposal) drawn with what was sent; false when nothing was
  const drawEntered = (pv: ProposedValueView): boolean => {
    const adds = (opts.entered?.get(pv.candidateId) ?? []).filter((a) => typeof a.content?.itemKey === 'string' && typeof a.content?.corrected?.type === 'string');
    if (adds.length === 0) return false;
    const box = boxOf(pv);
    if (box == null) return false;
    box.ref.candidateIds.push(pv.candidateId);
    adds.forEach((a, i) => {
      box.events.push({
        id: a.id ?? `${pv.candidateId}:entered:${i}`,
        streamIds: [streamOf(a.content.itemKey)],
        type: a.content.corrected.type,
        content: a.content.corrected.content,
        ...(typeof a.time === 'number' ? { time: a.time } : {})
      });
    });
    return true;
  };

  // 0.87.1: a box re-proposed on its day keeps no undated twin on the chart
  const twins = undatedTwinsOf(conv);
  for (const pv of conv.proposedValues) {
    const c = pv.item.content;
    if (c.grid == null || twins.has(pv.candidateId)) continue;
    // 0.96.0 (4.93.0): a box outside the photo is no box of its row: drawn (`not-visible`) only while she has not answered
    // it, and it never dates the row. 0.100.0 (B-2026-12-18-8): once answered (entered, skipped) it still draws the row on to
    // it, up to the day before the next row, so the day she entered or skipped stays on the chart
    if (notVisible(c)) {
      if (pv.state === 'open') boxOf(pv)?.ref.notVisibleIds.push(pv.candidateId);
      else if (!drawEntered(pv)) rowOf(pv, true);
      continue;
    }
    // a day she answered already (in her record, set aside, asked for) is not drawn as a draft, but the row goes on to
    // it: her records on that day are drawn there
    rowOf(pv);
    if (notRead(c)) {
      if (pv.state !== 'open') { drawEntered(pv); continue; }
      boxOf(pv)?.ref.notReadIds.push(pv.candidateId);
      continue;
    }
    // 0.87.0 (4.77.0): a box the chart marks unsure is asked, never proposed; once she confirmed or corrected it, it is drawn
    if (cmcConversation.isAsk(c) && pv.state === 'open') {
      boxOf(pv)?.ref.askIds.push(pv.candidateId);
      continue;
    }
    const p = c.proposal;
    if (p == null && pv.state !== 'open' && drawEntered(pv)) continue;
    if (!(DRAWN.has(pv.state) || (pv.state === 'skipped' && opts.sent?.has(pv.candidateId) === true)) || p == null || typeof p.itemKey !== 'string' || typeof p.type !== 'string') continue;
    const box = boxOf(pv);
    if (box == null) continue;
    const own = pv.state === 'corrected' && pv.writtenEventId != null ? opts.written?.(pv.writtenEventId) : null;
    if (isStampValue(c)) box.ref.stampIds.push(pv.candidateId);
    else box.ref.candidateIds.push(pv.candidateId);
    box.events.push({
      id: pv.candidateId,
      streamIds: [streamOf(p.itemKey)],
      type: own?.type ?? p.type,
      content: own != null ? own.content : p.content,
      ...(typeof p.time === 'number' ? { time: p.time } : {})
    });
    if (pv.state === 'corrected') box.edited = true;
  }

  const questions = conv.questions.filter((q) => q.code === cmcConversation.QUESTION_CODES.WHICH_ROW_DATE);
  const sorted = [...rows.values()].sort((a, b) => a.order - b.order || (a.page ?? 0) - (b.page ?? 0) || a.row - b.row);
  const startOf = (row: Row): string | null => {
    const g = gridRows.get(row.key) ?? null;
    // her day counts only while the contact kept it (`checking`, `dated`): never a day handed back
    const answered = g?.day != null && (g.state === 'checking' || g.state === 'dated') ? addDays(g.day, 1 - (g.askedColumn ?? 1)) : null;
    return row.start ?? (row.undated ? null : answered);
  };
  // an answered box outside the photo draws its row on to it, never past the day before the next row of the same page
  const lengthOf = (row: Row, i: number, startDate: string | null): number => {
    if (row.reach <= row.last) return row.last;
    const next = sorted[i + 1];
    const nextStart = next != null && next.attachmentId === row.attachmentId && next.page === row.page ? startOf(next) : null;
    const gap = startDate != null && nextStart != null ? Math.round((Date.parse(nextStart) - Date.parse(startDate)) / 86400000) : null;
    return Math.max(row.last, gap != null && gap > 0 ? Math.min(row.reach, gap) : row.reach);
  };
  const out: ConversationChartDraft['rows'] = sorted.map((row, i) => {
    const q = questions.find((x) => gridRowKey(x.item.content) === row.key) ?? null;
    const g = gridRows.get(row.key) ?? null;
    const startDate = startOf(row);
    const ref: ChartRowRef = {
      questionId: q?.item.id ?? null,
      anchor: q != null ? anchorOn<ChartAnchor>(q.item.content.context?.anchor, conv.about) : null,
      attachmentId: row.attachmentId,
      page: row.page,
      row: row.row,
      state: g?.state ?? 'unasked',
      notKeptDay: g?.notKeptDay ?? null,
      suggestedDay: q != null ? suggested[q.item.id] ?? null : null
    };
    const byDay = new Map<number, ChartDayRef>();
    days.set(row.key, byDay);
    const draftDays = [...row.boxes].sort((a, b) => a[0] - b[0]).map(([day, box]) => {
      const read = box.events.length > 0;
      // a box asked (0.87.0) is drawn as one not read: nothing of it is proposed
      const asked = box.ref.notReadIds.length > 0 || box.ref.askIds.length > 0;
      // 0.96.0 (4.93.0): a box outside the photo, nothing else of it (never with another value of its box)
      const hidden = !read && !asked && box.ref.notVisibleIds.length > 0;
      const state: DraftState = box.edited ? 'edited' : hidden ? NOT_VISIBLE : read && asked ? 'incomplete' : read ? 'draft' : 'unread';
      byDay.set(day, box.ref);
      return { day, events: box.events, state, ref: box.ref };
    });
    const lastDraft = draftDays.length > 0 ? draftDays[draftDays.length - 1].day : 0;
    // B-2026-12-14-27: where the row is on the paper, as her saved values name it (`hdsSourceAnchor`, `hdsSourceGrid`)
    const box: ChartDraftRowBox | null = typeof conv.about === 'string' && conv.about !== '' && row.attachmentId != null && row.page != null
      ? { eventId: conv.about, attachmentId: row.attachmentId, page: row.page, row: row.row }
      : null;
    const length = lengthOf(row, i, startDate);
    return { id: row.key, ...(startDate != null ? { startDate } : {}), ...(length > lastDraft ? { length } : {}), ref, ...(box != null ? { box } : {}), days: draftDays };
  });
  return { rows: out, days };
}
