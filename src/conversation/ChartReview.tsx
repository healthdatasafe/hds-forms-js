import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { buildCycleChart, canChart, CycleChart, daysToCheck, INTERCOURSE_ITEM, nextToCheck, registry } from 'hds-feminine-cycle-ui';
import type { ChartCycle, ChartDay, ChartEvent, CycleChartModel } from 'hds-feminine-cycle-ui';
import { cmcConversation } from 'hds-lib';
import type { CorrectionLike, DocumentConversation, ProposedValueView, QuestionView } from 'hds-lib';
import { AnchoredDocumentView, type AnchoredDocumentSource } from './AnchoredDocumentView';
import { AskCard } from './AskCard';
import type { PdfJsLike } from './pdfjs';
import { chartDraftOf, isIntercourseValue, type ChartAnchor, type ChartDayRef, type ChartDraftEvent, type ChartRowRef, type ChartSelection } from './chartDraft';
import { blockText, confirmsValues, isHandOver, isManaged, type ConversationActions, type ConversationOutcome } from './conversationRun';
import { ManagedLine } from './ManagedLine';
import { CONVERSATION_TEXTS, type ConversationTextKey } from './conversationTexts';
import { boxMismatchText, dayText, dayToTime, frequencyMissing, itemLabel, lineText, printedDateText, proposalText, tx } from './labels';
import type { RowBlock } from './rowBlock';
import { rowDaySourceOf, type RowDaySource } from './rowDaySuggestion';
import { isWritten, shownAtOf } from './rowBlock';
import { ValueCorrectionEditor } from './ValueCorrectionEditor';
import { stampLabel, stampOf } from './stamps';
import { StampSwatch } from './StampSwatch';
import { btn, card, cx, muted, small } from './ui';

/** The method whose paper chart is read (the only one hds-feminine-cycle-ui draws a chart of yet) */
const METHOD = 'creighton';

export interface ChartReviewProps {
  /** A dated grid's conversation (hds-lib `conversationOf`); anything else draws nothing */
  conversation: DocumentConversation;
  /** null: shown, no answer possible */
  actions: ConversationActions | null;
  /** Her own records, to draw beside the draft and compare (`same` / `differs`) */
  recorded?: ChartEvent[];
  /** The calendar day of one of her records, `YYYY-MM-DD`, in her zone (hds-feminine-cycle-ui `dayOf`); without it none is drawn */
  dayOf?: (event: ChartEvent) => string | null | undefined;
  /** Today in her zone, `YYYY-MM-DD`. Default: today on this device */
  today?: string;
  sourceOf: (attachmentId?: string) => AnchoredDocumentSource | null;
  loadPdfJs?: () => Promise<PdfJsLike>;
  pdfOptions?: Record<string, unknown>;
  /** Days per line. Default: 7 (a phone) */
  columns?: number;
  /** The chart's language (hds-feminine-cycle-ui `lang`); the review's own texts follow hds-lib's locale, as the other components */
  lang?: string;
  /** The contact's name, in a refusal that names it */
  contactName?: string;
  /**
   * "Enter this day" on a box not read, in a dated row: the host opens her own entry form for that day, then answers
   * `skip` on `candidateIds` once she saved (decided 2026-11-26: no provenance is claimed for what she types)
   */
  onEnterDay?: (day: { date: string; candidateIds: string[] }) => void;
  /**
   * "Replace with the chart's" on a day she recorded otherwise: after she said yes and the chart's value was confirmed,
   * the host removes `recordedEvents` (her own); false when it did not. Without it, only "Keep mine" is offered.
   */
  onReplace?: (replace: { candidateIds: string[]; recordedEvents: ChartEvent[] }) => Promise<boolean>;
  /** The stream of an item, for the chart (default: the item's stream in the model) */
  streamOf?: (itemKey: string) => string | null | undefined;
  className?: string;
  /**
   * 0.76.0 (D80): the selected box, controlled by the host (`null`: none). Left out, the review keeps its own selection
   * (as before). Controlled, the review changes nothing itself: it calls `onSelect` and waits for the prop.
   */
  selected?: ChartSelection | null;
  /**
   * 0.76.0 (D80): every selection the review makes (a tap on the chart, Previous / Next, the move to the next box after an
   * answer, `null` when none is left), with the box's day and where it is on the document. Never called for a change of
   * `selected` by the host.
   */
  onSelect?: (selection: ChartSelectionInfo | null) => void;
  /** 0.76.0 (D80): false draws no crop of the document in the day's panel (a host showing its own picture). Default true */
  showCrop?: boolean;
  /**
   * 0.76.0 (D80): where the day's panel goes. Given the ready-made panel (or the "pick a day" line) and the selection, its
   * return is drawn once, after the chart, and the panel is no longer drawn under its row; return a portal to place it
   * elsewhere.
   */
  renderDayPanel?: (panel: ReactNode, selection: ChartSelectionInfo | null) => ReactNode;
  /**
   * 0.77.0 (data-model 4.66.0, D84): each row's day asked in the row itself, under it: the crop of the asked box, the day
   * pre-filled when it can be deduced (hds-lib `suggestedRowDays`), "Save" and "Skip", answered through `actions.answer`.
   * A day that would not be kept is said before it is sent (hds-lib `rowDayRefusal`). Default false: the row says to
   * answer its question in the conversation. 0.78.0: an answered row (`checking`, `dated`) offers "Change the day" while
   * no value of it is sent or saved and the document is not `done` (`status`): her day pre-filled, checked the same way,
   * sent as a new `confirm` (the contact re-proposes the row's values on the new days); with the day the row would now
   * take when the row above changed (hds-lib ≥ 2.102.0 `suggestedRowDays({ answered })`).
   */
  askRowDays?: boolean;
  /**
   * 0.77.0: the day of column 1 the host was given for the chart (`YYYY-MM-DD`): pre-filled in the first asked row of the
   * first page, never sent without her tap
   */
  firstDay?: string | null;
  /**
   * 0.78.0: the latest `task-status` of the document (`hds.status`, R4; null before the first). With `done`, no row's day
   * is changed any more (`askRowDays`).
   */
  status?: string | null;
}

/** A selected box and what a host needs to follow it (0.76.0, D80) */
export interface ChartSelectionInfo extends ChartSelection {
  /** The box's day, `YYYY-MM-DD`; null in a row whose first day is not answered */
  date: string | null;
  /** Its values read (open, confirmed or corrected) */
  candidateIds: string[];
  /** Its parts not read, not answered yet */
  notReadIds: string[];
  /** 0.87.0 (data-model 4.77.0): its parts the chart marks unsure, asked on their own card, not answered yet */
  askIds: string[];
  /** 0.88.0 (data-model 4.78.0): its stamp a contact proposed, drawn (open, confirmed or corrected); never in `candidateIds` */
  stampIds: string[];
  /** 0.96.0 (data-model 4.93.0): the box outside the photo, not answered yet (`skip` only, never confirmed); only when it is one */
  notVisibleIds?: string[];
  /** Where the box is on the document (`page`, `bbox` in percent: x, y, width, height, origin top left) */
  anchor: ChartAnchor | null;
}

type Selected = ChartSelection;

const MEANWHILE = new Set(['changed-since-shown', 'answered', 'replaced', 'unknown-candidate']);
const CONFIRMABLE = new Set(['clear', 'check']);

/**
 * The band of the document that holds these boxes (0.88.0): the smallest box around those on the first one's attachment and
 * page; null when none has a `bbox`.
 */
function bandOf (anchors: Array<ChartAnchor | null>): ChartAnchor | null {
  const boxes = anchors.filter((a): a is ChartAnchor & { bbox: [number, number, number, number] } => a?.bbox != null);
  if (boxes.length === 0) return null;
  const first = boxes[0];
  const same = boxes.filter((a) => a.page === first.page && (a.attachmentId ?? null) === (first.attachmentId ?? null));
  const x = Math.min(...same.map((a) => a.bbox[0]));
  const y = Math.min(...same.map((a) => a.bbox[1]));
  const right = Math.max(...same.map((a) => a.bbox[0] + a.bbox[2]));
  const bottom = Math.max(...same.map((a) => a.bbox[1] + a.bbox[3]));
  return { ...first, bbox: [x, y, right - x, bottom - y] };
}

/** `day` moved by `n` days, `YYYY-MM-DD` */
function dayPlus (day: string, n: number): string {
  return new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

function localToday (): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Why a value was not saved, in words: changed meanwhile, the reasons the list shows, else that it failed */
function refusalText (reason: string, contactName: string | undefined): string {
  if (MEANWHILE.has(reason)) return tx('updated');
  if (reason === 'managed-session') return tx('managedSession');
  const block = reason === 'identity-not-confirmed' ? 'identity-open' : reason;
  const key = `block.${block}`;
  if (!Object.prototype.hasOwnProperty.call(CONVERSATION_TEXTS, key)) return tx('failed');
  const needsName = (CONVERSATION_TEXTS[key as ConversationTextKey].en as string).includes('{name}');
  return needsName && !contactName ? tx('failed') : blockText(block as RowBlock, contactName ?? '');
}

/**
 * A chart read from paper (a dated grid of a charting method), checked day by day: the chart with her own records beside
 * it (hds-feminine-cycle-ui `CycleChart`), under the row of the day she taps that day's box on her document and what was read, and
 * her answers: Confirm, Change, Not on my chart; on a day she recorded otherwise, Keep mine or Replace (asked twice); on a
 * box not read, Enter this day or Skip. A dated row can be confirmed at once, after its crop is shown, for its days read
 * in full that she did not record. Nothing is written without her tap; a value refused is said on its day. 0.77.0
 * (data-model 4.66.0): a value read before its row's day (undated) is shown, never answered; a row whose day is not
 * placed says so by its state; `askRowDays` asks the row's day in the row. Needs the chart's stylesheet: the host imports
 * `hds-feminine-cycle-ui/cycle-chart.css`.
 */
export function ChartReview ({
  conversation, actions, recorded = [], dayOf, today, sourceOf, loadPdfJs, pdfOptions, columns = 7, lang, contactName,
  onEnterDay, onReplace, streamOf, className, selected: selectedProp, onSelect, showCrop = true, renderDayPanel,
  askRowDays = false, firstDay = null, status = null
}: ChartReviewProps) {
  const [ownSelected, setOwnSelected] = useState<Selected | null>(null);
  // 0.78.0: the answered row whose day she is changing
  const [changingRow, setChangingRow] = useState<string | null>(null);
  // 0.76.0 (D80): controlled by the host when it passes `selected` (null included)
  const controlled = selectedProp !== undefined;
  const selected: Selected | null = controlled ? selectedProp : ownSelected;
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [rowOpen, setRowOpen] = useState<string | null>(null);
  // 0.88.0: the row whose sticker strip she is checking
  const [stampsOpen, setStampsOpen] = useState<string | null>(null);
  // one row's check at a time: the one she opens comes into view, its row named (provisional, Fable, D64)
  const rowCheckRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (rowOpen != null) rowCheckRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [rowOpen]);
  const [notice, setNotice] = useState<string | null>(null);
  // another box (the host's click on its picture too): no editor, ask or notice left open from the one before
  // (adjusted while rendering, so the one before never shows on the new box)
  const selectedKey = selected != null ? `${selected.cycleId}:${selected.day}` : '';
  const [openFor, setOpenFor] = useState(selectedKey);
  if (openFor !== selectedKey) {
    setOpenFor(selectedKey);
    setCorrecting(null);
    setReplacing(null);
    setNotice(null);
  }
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // what she saw: the server time of the conversation when a view of these items first showed (R3)
  const seen = useRef(new Map<string, number>());
  const modelRef = useRef<CycleChartModel<ChartDraftEvent | ChartEvent> | null>(null);

  const rep = registry.get(METHOD);
  if (rep == null || !canChart(rep)) return null;
  // D70: a professional's check for a person, each value sent to her (`actions.handOver`)
  const handOver = actions?.handOver ?? null;
  const who = handOver?.name ?? '';

  const byId = new Map<string, ChartEvent>(recorded.flatMap((e) => (typeof e.id === 'string' ? [[e.id, e] as [string, ChartEvent]] : [])));
  const todayIs = today ?? localToday();
  const draft = chartDraftOf(conversation, { streamOf, written: (id) => byId.get(id) ?? null, today: todayIs, firstDay, ...(handOver?.sent != null ? { sent: handOver.sent } : {}), ...(handOver?.entered != null ? { entered: handOver.entered } : {}) });
  if (draft.rows.length === 0) return null;
  const pvs = new Map<string, ProposedValueView>(conversation.proposedValues.map((pv) => [pv.candidateId, pv]));
  const pages = new Set(draft.rows.map((r) => (r.ref as ChartRowRef).page));
  const rowName = (ref: ChartRowRef): string => pages.size > 1 && ref.page != null ? tx('chart.rowOnPage', { page: ref.page, row: ref.row }) : tx('chart.row', { row: ref.row });
  const rows = draft.rows.map((r) => {
    const name = rowName(r.ref as ChartRowRef);
    return { ...r, title: r.startDate != null ? tx('chart.rowFrom', { row: name, date: dayText(r.startDate, lang) }) : name };
  });
  const built = buildCycleChart<ChartDraftEvent | ChartEvent>(recorded, rep, { dayOf: (e) => dayOf?.(e as ChartEvent) ?? null, today: todayIs, draftRows: rows });
  // her records on other days are not part of this chart: never said as "not on the chart"
  const model = { ...built, unplaced: built.unplaced.filter((u) => u.reason !== 'outside-rows') };
  // what she confirmed or corrected from this chart is the chart's own: a day is "recorded otherwise" only by a record
  // made elsewhere, never by her correction of one value while another of the day is still open
  const ownWritten = new Set(conversation.proposedValues.flatMap((pv) => (pv.writtenEventId != null ? [pv.writtenEventId] : [])));
  for (const c of model.cycles) {
    for (const d of c.days) {
      if (d.relation === 'differs' && d.events.every((e) => typeof e.id === 'string' && ownWritten.has(e.id))) delete d.relation;
    }
  }
  // the latest chart for `select` and `goNext`, which also run after an answer's await, from an older render's closure;
  // written here because no hook may follow the early returns above
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  modelRef.current = model;

  const refOf = (day: ChartDay<any>): ChartDayRef | null => (day.draft?.ref as ChartDayRef | undefined) ?? null;
  // 0.77.0 (4.66.0): an undated value (its row's day not placed yet) is shown, never answered
  const openOf = (ref: ChartDayRef | null): string[] => (ref?.candidateIds ?? []).filter((id) => {
    const pv = pvs.get(id);
    return pv?.state === 'open' && !cmcConversation.isUndatedGridValue(pv.item.content);
  });
  // 0.87.0 (4.77.0): a box the chart marks unsure, answerable once its day is placed (one without a reading always is)
  const asksOf = (ref: ChartDayRef | null): string[] => (ref?.askIds ?? []).filter((id) => {
    const pv = pvs.get(id);
    return pv?.state === 'open' && !cmcConversation.isUndatedGridValue(pv.item.content);
  });
  // 0.88.0 (4.78.0): a box's stamp, answerable once its day is placed, only from what shows it
  const stampsOf = (ref: ChartDayRef | null): string[] => (ref?.stampIds ?? []).filter((id) => {
    const pv = pvs.get(id);
    return pv?.state === 'open' && !cmcConversation.isUndatedGridValue(pv.item.content);
  });
  const actionable = (day: ChartDay<any>): boolean => {
    const ref = refOf(day);
    if (ref == null) return false;
    // a day the same as hers stays one to check while its values are open: she says it is already in her record
    // 0.96.0 (4.93.0): a box outside the photo (`notVisibleIds`) is never one to check: nothing to confirm, no next step
    return openOf(ref).length > 0 || ref.notReadIds.length > 0 || asksOf(ref).length > 0 || stampsOf(ref).length > 0;
  };
  const checkOpts = { actionable };
  const shownAtKey = (key: string): number => {
    if (!seen.current.has(key)) seen.current.set(key, shownAtOf(conversation));
    return seen.current.get(key)!;
  };
  const shownAt = (ids: string[]): number => shownAtKey(ids.map((id) => `${id}@${pvs.get(id)?.item.modified ?? ''}`).sort().join(','));
  const stillOpen = (id: string): boolean => pvs.get(id)?.state === 'open';
  const refusedIds = Object.keys(refused).filter(stillOpen);
  // refused for good (not the data changed meanwhile, not a failed call): never offered again with its row's stickers
  const settle = new Set(refusedIds.filter((id) => !MEANWHILE.has(refused[id]) && refused[id] !== 'failed'));

  /** What a host needs of a selected box (0.76.0, D80) */
  const infoOf = (sel: Selected | null, m: CycleChartModel<ChartDraftEvent | ChartEvent> | null): ChartSelectionInfo | null => {
    if (sel == null || m == null) return null;
    const d = m.cycles.find((c) => c.id === sel.cycleId)?.days.find((x) => x.day === sel.day) ?? null;
    const ref = d != null ? refOf(d) : null;
    return { cycleId: sel.cycleId, day: sel.day, date: d?.date ?? null, candidateIds: [...(ref?.candidateIds ?? [])], notReadIds: [...(ref?.notReadIds ?? [])], askIds: [...(ref?.askIds ?? [])], stampIds: [...(ref?.stampIds ?? [])], ...(ref != null && ref.notVisibleIds.length > 0 ? { notVisibleIds: [...ref.notVisibleIds] } : {}), anchor: ref?.anchor ?? null };
  };
  const select = (sel: Selected | null): void => {
    if (!controlled) setOwnSelected(sel);
    setCorrecting(null);
    setReplacing(null);
    setNotice(null);
    onSelect?.(infoOf(sel, modelRef.current));
  };
  const goNext = (): void => {
    const m = modelRef.current;
    const next = m != null ? nextToCheck(m, selected, checkOpts) : null;
    select(next != null ? { cycleId: next.cycle.id, day: next.day.day } : null);
  };

  /** One action at a time; its refusals kept per value, the values it covered cleared first. True when nothing was refused */
  const run = async (ids: string[], fn: () => Promise<ConversationOutcome>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    let failed: Record<string, string> = {};
    try {
      const out = await fn();
      // `in`, not `!out.ok`: a host compiling without strictNullChecks does not narrow on the boolean
      if ('reason' in out) failed = Object.fromEntries(ids.map((id) => [id, out.reason]));
      else for (const r of out.refused ?? []) failed[r.candidateId] = r.reason;
    } catch {
      failed = Object.fromEntries(ids.map((id) => [id, 'failed']));
    } finally {
      running.current = false;
      setBusy(false);
    }
    setRefused((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return { ...next, ...failed };
    });
    return Object.keys(failed).length === 0;
  };
  // a managed session never confirms or corrects (`canConfirm: false`): the day's answers are disabled, the notice says why
  const can = actions != null && !busy && confirmsValues(actions);

  // the day shown
  const cycle = selected != null ? model.cycles.find((c) => c.id === selected.cycleId) ?? null : null;
  const day = cycle != null && selected != null ? cycle.days.find((d) => d.day === selected.day) ?? null : null;

  const list = daysToCheck(model, checkOpts);
  const position = (cycleId: string, n: number): number => model.cycles.findIndex((c) => c.id === cycleId) * 100000 + n;
  const previous = selected != null
    ? [...list].reverse().find((t) => position(t.cycle.id, t.day.day) < position(selected.cycleId, selected.day)) ?? list.at(-1) ?? null
    : null;

  let detail: ReactNode = <p className={muted}>{tx('chart.pick')}</p>;
  if (cycle != null && day != null) {
    detail = (
      <DayDetail
        key={`${cycle.id}:${day.day}`}
        cycle={cycle} day={day} dayRef={refOf(day)} pvs={pvs} lang={lang} contactName={contactName}
        sourceOf={sourceOf} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
        can={can} actions={actions} busy={busy} refused={refused}
        correcting={correcting} setCorrecting={setCorrecting} replacing={replacing} setReplacing={setReplacing} notice={notice}
        onEnterDay={onEnterDay} onReplace={isManaged(actions) || isHandOver(actions) ? undefined : onReplace}
        handOver={handOver} showCrop={showCrop} askRowDays={askRowDays}
        act={async (ids, fn, after) => {
          const ok = await run(ids, fn);
          if (!ok) return;
          const kept = after != null ? await after() : null;
          if (kept != null) { setNotice(kept); return; }
          goNext();
        }}
        shownAt={shownAt}
        hasPrevious={previous != null && list.length > 0}
        hasNext={list.length > 0}
        onPrevious={() => { if (previous != null) select({ cycleId: previous.cycle.id, day: previous.day.day }); }}
        onNext={goNext}
      />
    );
  }

  // the day's detail sits under its own row, above the next row and the legend: on a phone no scroll to reach it
  const rowNote = (c: ChartCycle<any>): ReactNode => {
    const confirm = rowConfirm(c);
    const stamps = rowStamps(c);
    // with renderDayPanel (0.76.0, D80) the host places the panel: never under its row
    const here = renderDayPanel == null && cycle != null && day != null && c.id === cycle.id ? detail : null;
    if (confirm == null && stamps == null && here == null) return null;
    return <>{confirm}{stamps}{here != null && <div className='mt-2'>{here}</div>}</>;
  };

  /**
   * 0.88.0 (data-model 4.78.0, D97): the row's sticker strip, its open stamps as swatches by day (a tap opens that day), and
   * their check in 2 taps: "Check the n stickers of {row}", then, beside the row's picture band, "Yes". The confirm names the
   * stamps only, each in `stampsShown`; never the codes, never a stamp the strip does not show. A stamp refused for good
   * (`settle`) leaves the strip and stays on its day; one whose call failed or that changed meanwhile stays offered.
   */
  const rowStamps = (c: ChartCycle<any>): ReactNode => {
    const ref = (c.ref as ChartRowRef | undefined) ?? null;
    if (ref == null || c.startDate == null) return null;
    const items = c.days.flatMap((d) => stampsOf(refOf(d)).filter((id) => !settle.has(id)).map((id) => ({ day: d.day, id, anchor: refOf(d)!.anchor, stamp: stampOf(pvs.get(id)!.item.content.proposal) })));
    if (items.length === 0) return null;
    const name = rowName(ref);
    const ids = items.map((x) => x.id);
    const n = ids.length;
    const strip = (
      <ul className='mt-1 flex flex-wrap gap-1' aria-label={tx('chart.stampsStrip', { row: name })}>
        {items.map((x) => (
          <li key={x.id}>
            <button
              type='button' className={cx(btn.ghost, 'min-h-11 px-1')} data-chart-stamp-swatch={x.id}
              aria-label={tx('chart.stampDay', { n: x.day, stamp: x.stamp != null ? stampLabel(x.stamp.method, x.stamp.stamp) : '' })}
              onClick={() => select({ cycleId: c.id, day: x.day })}
            >
              {x.stamp != null && <StampSwatch method={x.stamp.method} stamp={x.stamp.stamp} named={false} size={20} />}
              <span aria-hidden='true' className='ml-1 text-xs'>{x.day}</span>
            </button>
          </li>
        ))}
      </ul>
    );
    if (actions == null) return <div className='mt-1' data-chart-stamps={c.id}><p className={small}>{tx('chart.stampsStrip', { row: name })}</p>{strip}</div>;
    if (stampsOpen !== c.id) {
      return (
        <div className='mt-1' data-chart-stamps={c.id}>
          <p className={small}>{tx('chart.stampsStrip', { row: name })}</p>
          {strip}
          <button type='button' className={btn.outline} disabled={!can} data-chart-stamps-confirm={c.id} onClick={() => setStampsOpen(c.id)}>
            {n === 1 ? tx('chart.stampsConfirmOne', { row: name }) : tx('chart.stampsConfirm', { row: name, n })}
          </button>
        </div>
      );
    }
    const at = shownAt(ids);
    const band = bandOf(items.map((x) => x.anchor));
    return (
      <div className={cx(card, 'mt-2 space-y-2')} data-chart-stamps-check={c.id}>
        <p className='text-sm'>{tx('chart.stampsCheck', { row: name })}</p>
        {strip}
        <AnchoredDocumentView
          source={sourceOf(band?.attachmentId ?? ref.attachmentId ?? undefined)}
          anchor={band != null ? { page: band.page, bbox: band.bbox } : null}
          label={tx('chart.stampsStrip', { row: name })}
          loadPdfJs={loadPdfJs}
          pdfOptions={pdfOptions}
        />
        <div className='flex flex-wrap gap-2'>
          <button
            type='button' className={btn.primary} disabled={!can} data-chart-stamps-yes={c.id}
            onClick={async () => { if (await run(ids, () => actions.confirm(ids, at, undefined, ids))) setStampsOpen(null); }}
          >
            {n === 1 ? tx('chart.stampsYesOne') : tx('chart.stampsYes', { n })}
          </button>
          <button type='button' className={btn.ghost} disabled={busy} onClick={() => setStampsOpen(null)}>{tx('cancel')}</button>
        </div>
      </div>
    );
  };

  /** 0.77.0 (askRowDays): the row's day asked in the row, while its question waits */
  const rowAsk = (c: ChartCycle<any>, ref: ChartRowRef, name: string): ReactNode => {
    if (!askRowDays || actions == null || ref.questionId == null) return null;
    const q = conversation.questions.find((x) => x.item.id === ref.questionId) ?? null;
    if (q == null || !q.answerable || q.state !== 'open') return null;
    const qid = q.item.id;
    const at = shownAtKey(`q:${qid}@${q.item.modified}`);
    const refusal = refused[qid] != null ? refusalText(refused[qid], contactName) : null;
    return (
      <RowDayAsk
        key={`${qid}@${q.item.modified}`}
        rowId={c.id} question={q} name={name} suggestedDay={ref.suggestedDay} daySource={rowDaySourceOf(conversation, qid, firstDay)}
        today={todayIs} busy={busy} refusal={refusal}
        source={sourceOf(ref.anchor?.attachmentId ?? ref.attachmentId ?? undefined)}
        anchor={ref.anchor} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
        check={(day) => {
          const why = cmcConversation.rowDayRefusal(conversation, qid, day, todayIs);
          // a question hds-lib cannot place is sent as is: the contact checks every day it is given
          return why === 'unknown-question' ? null : why;
        }}
        onSave={(day) => run([qid], () => actions.answer(qid, { action: 'confirm', time: dayToTime(day), timePrecision: 'day' }, at))}
        onSkip={() => run([qid], () => actions.answer(qid, { action: 'skip' }, at))}
      />
    );
  };

  // 0.78.0 (askRowDays): the rows as hds-lib reads them, and the day an answered row would now take (2.102.0 `answered`)
  const gridRowList = askRowDays ? cmcConversation.gridRows(conversation) : [];
  const resuggested = askRowDays ? cmcConversation.suggestedRowDays(conversation, { today: todayIs, firstDay, answered: true }) : {};

  /**
   * 0.78.0 (askRowDays): her day of an answered row (`checking`, `dated`) changed in the row, sent as a new `confirm`, while
   * nothing of the row is sent or saved and the document is not `done`; once a value is, a line says its day is kept
   */
  const rowChange = (c: ChartCycle<any>, ref: ChartRowRef, name: string): ReactNode => {
    if (!askRowDays || actions == null || ref.questionId == null || status === 'done') return null;
    if (ref.state !== 'checking' && ref.state !== 'dated') return null;
    const q = conversation.questions.find((x) => x.item.id === ref.questionId) ?? null;
    const g = gridRowList.find((r) => r.question?.item.id === ref.questionId) ?? null;
    // a row the contact dated holds her answer, even when the conversation does not carry it (0.78.1)
    if (q == null || g == null || !q.answerable || (q.state !== 'answered' && g.state !== 'dated')) return null;
    // her day, from her answer; 0.78.1: else from the row's dated values (a conversation without her answer items, as a
    // session's draft or a list that did not read her `sent` child, B-2026-12-02 MF walk), at the asked box
    const datedValue = g.values.find((v) => typeof v.item.content.proposal?.time === 'number' && Number.isInteger(v.item.content.grid?.column));
    const current = g.day ?? (datedValue != null && g.askedColumn != null
      ? dayPlus(new Date((datedValue.item.content.proposal.time as number) * 1000).toISOString().slice(0, 10), g.askedColumn - (datedValue.item.content.grid.column as number))
      : null);
    if (current == null) return null;
    const sent = g.values.some((v) => handOver?.sent?.has(v.candidateId) === true);
    if (sent || g.values.some((v) => v.writtenEventId != null || isWritten(conversation, v))) {
      return (
        <p className={cx(small, 'mt-1')} data-chart-row-day-kept={c.id}>
          {sent ? tx('chart.rowDayKeptSent', { row: name, name: who }) : tx('chart.rowDayKept', { row: name })}
        </p>
      );
    }
    const qid = q.item.id;
    const other = resuggested[qid] != null && resuggested[qid] !== current ? resuggested[qid] : null;
    // 0.81.0: said by where the day comes from, as hds-lib ≥ 2.108.1 takes it (the first asked row of page 1, not row 1)
    const daySource = rowDaySourceOf(conversation, qid, firstDay);
    const printed = daySource?.kind === 'printed' ? printedDateText(daySource.printed, lang) : null;
    const hint = other == null
      ? null
      : {
          day: other,
          text: printed != null
            ? tx('chart.rowDayNowPrinted', { row: name, printed, day: dayText(other, lang) })
            : daySource?.kind === 'first-day'
              ? tx('chart.rowDayNowFirst', { row: name, day: dayText(other, lang) })
              : tx('chart.rowDayNowAfter', { row: name, end: dayText(dayPlus(other, -(g.askedColumn ?? 1)), lang), day: dayText(other, lang) })
        };
    if (changingRow !== c.id) {
      return (
        <div className='mt-1'>
          {hint != null && <p className={small} data-row-day-now={hint.day}>{hint.text}</p>}
          <button type='button' className={btn.link} disabled={busy} aria-label={tx('chart.rowDayChange', { row: name })} data-chart-row-change={c.id} onClick={() => setChangingRow(c.id)}>
            {tx('row-date.change')}
          </button>
        </div>
      );
    }
    const at = shownAtKey(`q:${qid}@${q.item.modified}`);
    const refusal = refused[qid] != null ? refusalText(refused[qid], contactName) : null;
    return (
      <RowDayAsk
        key={`change:${qid}@${q.item.modified}`}
        rowId={c.id} question={q} name={name} suggestedDay={null} daySource={daySource} current={current} hint={hint} lang={lang}
        today={todayIs} busy={busy} refusal={refusal}
        source={sourceOf(ref.anchor?.attachmentId ?? ref.attachmentId ?? undefined)}
        anchor={ref.anchor} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
        check={(day) => {
          const why = cmcConversation.rowDayRefusal(conversation, qid, day, todayIs);
          return why === 'unknown-question' ? null : why;
        }}
        onSave={async (day) => {
          // the same answer as the first: the contact re-proposes the row's values on the new days
          const ok = await run([qid], () => actions.answer(qid, { action: 'confirm', time: dayToTime(day), timePrecision: 'day' }, at));
          if (ok) setChangingRow(null);
          return ok;
        }}
        onCancel={() => setChangingRow(null)}
      />
    );
  };

  /** 0.77.0 (4.66.0): a row whose day is not placed, by its state; else its confirm at once */
  const rowConfirm = (c: ChartCycle<any>): ReactNode => {
    if (c.row == null) return null;
    const ref = (c.ref as ChartRowRef | undefined) ?? null;
    if (ref == null) return null;
    const name = rowName(ref);
    const line = (state: string, text: string): ReactNode => <p className={cx(small, 'mt-1')} data-chart-row-state={state}>{text}</p>;
    if (ref.state === 'set-aside') return line('set-aside', tx('chart.rowSetAside', { row: name }));
    if (ref.state === 'day-not-kept') {
      return <>{line('day-not-kept', tx('chart.rowNotKept', { row: name, day: ref.notKeptDay != null ? dayText(ref.notKeptDay, lang) : '' }))}{rowAsk(c, ref, name)}</>;
    }
    const change = rowChange(c, ref, name);
    if (c.startDate == null) {
      if (ref.state === 'checking') return <>{line('checking', contactName ? tx('chart.rowChecking', { row: name, name: contactName }) : tx('chart.rowCheckingNoName', { row: name }))}{change}</>;
      const ask = ref.state === 'asked' ? rowAsk(c, ref, name) : null;
      if (ask != null) return <>{line('asked', tx('chart.rowAsked', { row: name }))}{ask}</>;
      return <p className={cx(small, 'mt-1')} data-chart-row-undated={c.id}>{tx('chart.rowUndated', { row: name })}</p>;
    }
    // only its days read in full, not recorded, every value confirmable with its day: never incomplete, unread, edited, differs
    const eligible = c.days.filter((d) => {
      const r = refOf(d);
      // 0.87.0: never a box with a part the chart marks unsure (asked on its own card)
      if (r == null || d.draft?.state !== 'draft' || d.events.length > 0 || d.relation != null || r.notReadIds.length > 0 || r.askIds.length > 0 || r.candidateIds.length === 0) return false;
      return r.candidateIds.every((id) => {
        const pv = pvs.get(id);
        return pv != null && pv.state === 'open' && CONFIRMABLE.has(pv.item.content.status) && typeof pv.item.content.proposal?.time === 'number';
      });
    });
    // 0.78.0: no row confirmed at once while she changes its day
    if (eligible.length === 0 || actions == null || changingRow === c.id) return change;
    const ids = eligible.flatMap((d) => refOf(d)!.candidateIds);
    const n = eligible.length;
    if (rowOpen !== c.id) {
      return (
        <div className='mt-1'>
          {change}
          <button type='button' className={btn.outline} disabled={!can} data-chart-row-confirm={c.id} onClick={() => setRowOpen(c.id)}>
            {handOver != null
              ? (n === 1 ? tx('handOver.rowSendOne', { row: name, name: who }) : tx('handOver.rowSend', { row: name, n, name: who }))
              : (n === 1 ? tx('chart.rowConfirmOne', { row: name }) : tx('chart.rowConfirm', { row: name, n }))}
          </button>
        </div>
      );
    }
    const at = shownAt(ids);
    return (
      <div ref={rowCheckRef} className={cx(card, 'mt-2 space-y-2')} data-chart-row-check={c.id}>
        <p className='text-sm'>{handOver != null ? tx('handOver.rowCheck', { n, row: name, name: who }) : tx('chart.rowCheck', { n, row: name })}</p>
        <AnchoredDocumentView
          source={sourceOf(ref.anchor?.attachmentId ?? ref.attachmentId ?? undefined)}
          anchor={ref.anchor != null ? { page: ref.anchor.page, bbox: ref.anchor.bbox } : null}
          label={name}
          loadPdfJs={loadPdfJs}
          pdfOptions={pdfOptions}
        />
        <div className='flex flex-wrap gap-2'>
          <button
            type='button' className={btn.primary} disabled={!can}
            onClick={async () => { if (await run(ids, () => actions.confirm(ids, at))) setRowOpen(null); }}
          >
            {handOver != null
              ? (n === 1 ? tx('handOver.rowYesOne', { row: name, name: who }) : tx('handOver.rowYes', { n, row: name, name: who }))
              : (n === 1 ? tx('chart.rowYesOne', { row: name }) : tx('chart.rowYes', { n, row: name }))}
          </button>
          <button type='button' className={btn.ghost} disabled={busy} onClick={() => setRowOpen(null)}>{tx('cancel')}</button>
        </div>
      </div>
    );
  };

  const refusedDays = new Set(refusedIds);
  const renderDay = (d: ChartDay<any>): ReactNode => {
    const r = refOf(d);
    if (r == null || ![...r.candidateIds, ...r.notReadIds, ...r.askIds, ...r.stampIds, ...r.notVisibleIds].some((id) => refusedDays.has(id))) return null;
    return <span className='block text-xs font-bold text-red-700 dark:text-red-400' data-chart-refused=''><span aria-hidden='true'>!</span><span className='sr-only'>{tx('chart.refusedMark')}</span></span>;
  };

  return (
    <div className={cx('space-y-4', className)} data-chart-review=''>
      <ManagedLine actions={actions} className={muted} />
      {refusedIds.length > 0 && (
        <p className='text-sm text-red-700 dark:text-red-400' role='status' data-chart-refused-count=''>
          {refusedIds.length === 1 ? tx('chart.refusedOne') : tx('chart.refused', { n: refusedIds.length })}
        </p>
      )}
      <CycleChart
        model={model}
        columns={columns}
        lang={lang}
        onActivateDay={(c, d) => select({ cycleId: c.id, day: d.day })}
        actionable={actionable}
        selected={selected}
        rowNote={rowNote}
        renderDay={renderDay}
      />
      {renderDayPanel != null
        ? renderDayPanel(detail, cycle != null && day != null ? infoOf(selected, model) : null)
        : (cycle == null || day == null) && detail}
    </div>
  );
}

interface RowDayAskProps {
  rowId: string;
  question: QuestionView;
  name: string;
  /** The day pre-filled, never sent without her tap */
  suggestedDay: string | null;
  /**
   * 0.81.0: where a pre-filled day comes from (`rowDaySourceOf`): the date written in the marked box, the chart's first
   * day (the first asked row of page 1 only), or the day after the row above ends
   */
  daySource: RowDaySource | null;
  today: string;
  busy: boolean;
  /** Why the last answer was not saved, in words */
  refusal: string | null;
  source: AnchoredDocumentSource | null;
  anchor: ChartAnchor | null;
  loadPdfJs?: () => Promise<PdfJsLike>;
  pdfOptions?: Record<string, unknown>;
  /** Why the day would not be kept (hds-lib `rowDayRefusal`), null when it can be sent */
  check: (day: string) => cmcConversation.RowDayRefusal | null;
  onSave: (day: string) => Promise<boolean>;
  /** Skip, while the row is asked */
  onSkip?: () => Promise<boolean>;
  /** 0.78.0, a change of her day: the day she gave (pre-filled, not sent again), and Cancel instead of Skip */
  current?: string | null;
  onCancel?: () => void;
  /** 0.78.0: the day the row would now take (the row above changed), offered, never sent without her tap */
  hint?: { day: string; text: string } | null;
  lang?: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A row's day asked in the row (0.77.0, askRowDays): the crop of its asked box, the day pre-filled, Save, Skip. 0.78.0:
 * with `current`, her day of an answered row changed (Save, Cancel)
 */
function RowDayAsk ({ rowId, question, name, suggestedDay, daySource, today, busy, refusal, source, anchor, loadPdfJs, pdfOptions, check, onSave, onSkip, current = null, onCancel, hint = null, lang }: RowDayAskProps) {
  const [typed, setTyped] = useState<string | null>(current);
  const [why, setWhy] = useState<cmcConversation.RowDayRefusal | null>(null);
  const dayId = useId();
  const day = typed ?? suggestedDay ?? '';
  const prefilled = typed == null && suggestedDay != null;
  // 0.81.0: the date written in the marked box, a day and a month, never a year (as `QuestionCard`)
  const printed = daySource?.kind === 'printed' ? printedDateText(daySource.printed, lang) : null;
  const suggestedText = printed != null
    ? tx('row-date.suggestedPrinted', { printed })
    : daySource?.kind === 'first-day'
      ? tx('row-date.suggestedFirst')
      : tx('row-date.suggested', { n: daySource?.kind === 'after-row' ? daySource.row : Number((question.item.content.grid ?? question.item.content.context?.grid)?.row) - 1 });
  const can = question.answerable && !busy;
  const whole = ISO_DAY.test(day) && day >= '1900';
  const changing = current != null;
  return (
    <div className={cx(card, 'mt-2 space-y-2')} {...(changing ? { 'data-chart-row-change-ask': rowId } : { 'data-chart-row-ask': rowId })}>
      {anchor != null && (
        <AnchoredDocumentView
          source={source}
          anchor={{ page: anchor.page, bbox: anchor.bbox }}
          label={tx('chart.rowDayLabel', { row: name })}
          loadPdfJs={loadPdfJs}
          pdfOptions={pdfOptions}
        />
      )}
      <div className='flex flex-wrap items-center gap-2'>
        <label htmlFor={dayId} className='text-sm'>{tx('chart.rowDayLabel', { row: name })}</label>
        <input
          id={dayId} type='date' value={day} max={today}
          onChange={(e) => { setTyped(e.target.value); setWhy(null); }}
          className='h-11 rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-gray-600 dark:bg-gray-800'
        />
        <button
          type='button' className={btn.primary} disabled={!can || !whole || (changing && day === current)}
          onClick={() => {
            const refused = check(day);
            setWhy(refused);
            if (refused == null) onSave(day);
          }}
        >
          {tx('save')}
        </button>
        {onCancel != null
          ? <button type='button' className={btn.ghost} disabled={busy} onClick={onCancel}>{tx('cancel')}</button>
          : onSkip != null && <button type='button' className={btn.ghost} disabled={!can} onClick={() => { onSkip(); }}>{tx('skip')}</button>}
      </div>
      {hint != null && (
        <div className='flex flex-wrap items-center gap-2'>
          <p className={small} data-row-day-now={hint.day}>{hint.text}</p>
          {day !== hint.day && (
            <button type='button' className={btn.outline} disabled={busy} onClick={() => { setTyped(hint.day); setWhy(null); }}>{tx('chart.rowDayUse', { day: dayText(hint.day, lang) })}</button>
          )}
        </div>
      )}
      {prefilled && (
        <p className={small} data-row-day-suggested={suggestedDay} data-row-day-source={daySource?.kind ?? ''}>{suggestedText}</p>
      )}
      {printed != null && !prefilled && hint == null && (
        <p className={small} data-row-printed-date=''>{tx('row-date.printed', { printed })}</p>
      )}
      {why != null && <p className='text-sm text-red-700 dark:text-red-400' role='alert' data-row-day-refused={why}>{tx(`row-date.refused.${why}` as ConversationTextKey)}</p>}
      {why == null && refusal != null && <p className='text-sm text-red-700 dark:text-red-400' role='alert'>{refusal}</p>}
    </div>
  );
}

interface DayDetailProps {
  cycle: ChartCycle<any>;
  day: ChartDay<any>;
  dayRef: ChartDayRef | null;
  pvs: Map<string, ProposedValueView>;
  lang?: string;
  contactName?: string;
  sourceOf: ChartReviewProps['sourceOf'];
  loadPdfJs?: ChartReviewProps['loadPdfJs'];
  pdfOptions?: Record<string, unknown>;
  can: boolean;
  actions: ConversationActions | null;
  busy: boolean;
  refused: Record<string, string>;
  correcting: string | null;
  setCorrecting: (id: string | null) => void;
  replacing: string | null;
  setReplacing: (key: string | null) => void;
  notice: string | null;
  onEnterDay?: ChartReviewProps['onEnterDay'];
  onReplace?: ChartReviewProps['onReplace'];
  /** Runs an answer; `after` (Replace) gives a line to show instead of moving on */
  act: (ids: string[], fn: () => Promise<ConversationOutcome>, after?: () => Promise<string | null>) => Promise<void>;
  shownAt: (ids: string[]) => number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** D70: the person the values are sent to, and those already sent */
  handOver?: { name: string; sent?: ReadonlySet<string>; entered?: ReadonlyMap<string, readonly CorrectionLike[]> } | null;
  /** 0.76.0 (D80): false draws no crop of the box */
  showCrop?: boolean;
  /** 0.77.0: the row's day is asked in the row */
  askRowDays?: boolean;
}

/** The day she tapped: what was read, her answers by case, the box on her document, previous / next */
function DayDetail ({
  cycle, day, dayRef, pvs, lang, contactName, sourceOf, loadPdfJs, pdfOptions, can, actions, busy, refused, correcting, setCorrecting,
  replacing, setReplacing, notice, onEnterDay, onReplace, act, shownAt, hasPrevious, hasNext, onPrevious, onNext, handOver = null,
  showCrop = true, askRowDays = false
}: DayDetailProps) {
  const who = handOver?.name ?? '';
  const read = (dayRef?.candidateIds ?? []).map((id) => pvs.get(id)).filter((pv): pv is ProposedValueView => pv != null);
  const notReadPvs = (dayRef?.notReadIds ?? []).map((id) => pvs.get(id)).filter((pv): pv is ProposedValueView => pv != null);
  // 0.87.0 (4.77.0): the parts the chart marks unsure, asked on their own card (never with the day's Confirm or Change)
  const askPvs = (dayRef?.askIds ?? []).map((id) => pvs.get(id)).filter((pv): pv is ProposedValueView => pv != null && pv.state === 'open');
  const askIds = askPvs.map((pv) => pv.candidateId);
  // 0.77.0 (4.66.0): an undated value is shown as read, never answered: no confirm, change, skip or entry on it
  const stampViews = (dayRef?.stampIds ?? []).map((id) => pvs.get(id)).filter((pv): pv is ProposedValueView => pv != null);
  const undated = [...read, ...askPvs, ...stampViews].some((pv) => pv.state === 'open' && cmcConversation.isUndatedGridValue(pv.item.content));
  const open = read.filter((pv) => pv.state === 'open' && !cmcConversation.isUndatedGridValue(pv.item.content)).map((pv) => pv.candidateId);
  const notReadIds = notReadPvs.map((pv) => pv.candidateId);
  // 0.96.0 (data-model 4.93.0): the box outside the photo, open: never confirmed, `skip` only; she may enter the day herself
  const notVisiblePvs = (dayRef?.notVisibleIds ?? []).map((id) => pvs.get(id)).filter((pv): pv is ProposedValueView => pv != null && pv.state === 'open');
  const notVisibleIds = notVisiblePvs.map((pv) => pv.candidateId);
  const dated = cycle.startDate != null && day.date != null;
  const state = day.draft?.state;
  const title = [cycle.title, tx('chart.day', { n: day.day }), day.date != null ? dayText(day.date, lang) : null].filter(Boolean).join(' · ');
  const texts = [...new Set([...read.map((pv) => pv.candidateId), ...notReadIds, ...askIds, ...stampViews.map((pv) => pv.candidateId), ...notVisibleIds].filter((id) => refused[id] != null && pvs.get(id)?.state === 'open').map((id) => refusalText(refused[id], contactName)))];
  const first = read[0] ?? notReadPvs[0] ?? askPvs[0] ?? stampViews[0] ?? notVisiblePvs[0];
  const label = first != null ? lineText(first.item.content) : title;
  const replaceKey = `${cycle.id}:${day.day}`;

  const ids = [...open, ...notReadIds];
  const at = shownAt(ids);

  // 0.92.0 (data-model 4.86.0, D118): the box's I (intercourse). On a day she recorded (same, differs), or whose record holds
  // an I, it is answered on its own; on a day with nothing recorded, the day's answers cover it, and "Remove the I" skips it
  const openI = open.filter((id) => isIntercourseValue(pvs.get(id)?.item.content));
  const herI = day.intercourse === true;
  const iApart = day.relation != null || herI;
  const covered = iApart ? open.filter((id) => !openI.includes(id)) : open;
  const notOnChart = [...covered, ...notReadIds];

  let answers: ReactNode = null;
  if (actions != null && open.length > 0 && correcting != null && open.includes(correcting)) {
    const pv = pvs.get(correcting)!;
    answers = (
      <ValueCorrectionEditor
        proposal={pv.item.content.proposal}
        busy={busy}
        onSubmit={(correction) => { act([correcting], () => actions.correct(correcting, correction, at)); }}
        onCancel={() => setCorrecting(null)}
      />
    );
  } else if (actions != null && covered.length > 0 && day.relation === 'differs') {
    answers = replacing === replaceKey && onReplace != null
      ? (
        <div className='space-y-2' data-chart-replace-ask=''>
          <p className='text-sm font-semibold'>{tx('chart.replaceAsk', { date: day.date != null ? dayText(day.date, lang) : title })}</p>
          <div className='flex flex-wrap gap-2'>
            <button
              type='button' className={btn.primary} disabled={!can}
              onClick={() => {
                act(covered, () => actions.confirm(covered, at), async () => {
                  let removed = false;
                  // 0.92.0: her I stays (the box's I is answered on its own)
                  const hers = (day.events as ChartEvent[]).filter((e) => !(e.streamIds?.includes(INTERCOURSE_ITEM) ?? false));
                  try { removed = await onReplace({ candidateIds: covered, recordedEvents: hers }); } catch { removed = false; }
                  return removed ? null : tx('chart.replaceKept');
                });
              }}
            >
              {tx('chart.replaceYes')}
            </button>
            <button type='button' className={btn.ghost} disabled={busy} onClick={() => setReplacing(null)}>{tx('cancel')}</button>
          </div>
        </div>
        )
      : (
        <div className='flex flex-wrap gap-2'>
          <button type='button' className={btn.primary} disabled={!can} onClick={() => { act(covered, () => actions.dismiss(covered, 'duplicate', at)); }}>{handOver != null ? tx('handOver.keepHers', { name: who }) : tx('chart.keepMine')}</button>
          {onReplace != null && <button type='button' className={btn.outline} disabled={!can || !dated} onClick={() => setReplacing(replaceKey)}>{tx('chart.replace')}</button>}
        </div>
        );
  } else if (actions != null && covered.length > 0 && day.relation === 'same') {
    answers = (
      <div className='flex flex-wrap gap-2'>
        <button type='button' className={btn.primary} disabled={!can} onClick={() => { act(covered, () => actions.dismiss(covered, 'duplicate', at)); }}>{handOver != null ? tx('handOver.alreadyHers', { name: who }) : tx('duplicate')}</button>
      </div>
    );
  } else if (actions != null && covered.length > 0) {
    answers = (
      <div className='flex flex-wrap gap-2'>
        <button type='button' className={btn.primary} disabled={!can || !dated} onClick={() => { act(covered, () => actions.confirm(covered, at)); }}>{handOver != null ? tx('handOver.send', { name: who }) : tx('confirm')}</button>
        {read.filter((pv) => covered.includes(pv.candidateId) && pv.item.content.proposal != null).map((pv) => (
          <button
            key={pv.candidateId} type='button' className={btn.outline} disabled={!can || !dated}
            aria-label={covered.length > 1 ? tx('chart.changeOne', { line: lineText(pv.item.content) }) : undefined}
            onClick={() => setCorrecting(pv.candidateId)}
          >
            {tx('chart.change')}
          </button>
        ))}
        <button type='button' className={btn.ghost} disabled={!can} onClick={() => { act(notOnChart, () => actions.dismiss(notOnChart, 'skip', at)); }}>{handOver != null ? tx('handOver.notOnChart') : tx('chart.notOnChart')}</button>
        {/* 0.92.0: the I alone set aside, the rest of the box still to answer */}
        {openI.length > 0 && covered.length > openI.length && (
          <button type='button' className={btn.ghost} disabled={!can} data-chart-intercourse-remove='' onClick={() => { act(openI, () => actions.dismiss(openI, 'skip', at)); }}>{tx('chart.removeIntercourse')}</button>
        )}
      </div>
    );
  }

  // 0.92.0 (D118): the box's I on a day she recorded, or whose record holds an I: its own answers
  const intercourse = actions != null && iApart && openI.length > 0 && replacing !== replaceKey && (correcting == null || !open.includes(correcting))
    ? (
      <div className='space-y-1' data-chart-intercourse=''>
        <p className='text-sm'>{tx('chart.intercourseRead')}</p>
        <div className='flex flex-wrap gap-2'>
          {herI
            ? (
              <button type='button' className={btn.primary} disabled={!can} onClick={() => { act(openI, () => actions.dismiss(openI, 'duplicate', at)); }}>{handOver != null ? tx('handOver.alreadyHers', { name: who }) : tx('duplicate')}</button>
              )
            : (
              <>
                <button type='button' className={btn.primary} disabled={!can || !dated} onClick={() => { act(openI, () => actions.confirm(openI, at)); }}>{handOver != null ? tx('handOver.send', { name: who }) : tx('chart.intercourseConfirm')}</button>
                <button
                  type='button' className={btn.outline} disabled={!can || !dated}
                  aria-label={tx('chart.changeOne', { line: lineText(pvs.get(openI[0])!.item.content) })}
                  onClick={() => setCorrecting(openI[0])}
                >
                  {tx('chart.change')}
                </button>
                <button type='button' className={btn.ghost} disabled={!can} data-chart-intercourse-remove='' onClick={() => { act(openI, () => actions.dismiss(openI, 'skip', at)); }}>{tx('chart.removeIntercourse')}</button>
              </>
              )}
        </div>
      </div>
      )
    : null;

  // the part of the box not read: hers to enter, or to skip (decided 2026-11-26)
  const unread = actions != null && notReadIds.length > 0 && replacing !== replaceKey && (correcting == null || !open.includes(correcting))
    ? (
      <div className='flex flex-wrap gap-2' data-chart-unread-answers=''>
        {onEnterDay != null && dated && (
          <button type='button' className={btn.primary} disabled={!can} onClick={() => onEnterDay({ date: day.date!, candidateIds: notReadIds })}>{tx('chart.enterIt')}</button>
        )}
        <button type='button' className={btn.ghost} disabled={!can} onClick={() => { act(notReadIds, () => actions.dismiss(notReadIds, 'skip', at)); }}>{tx('skip')}</button>
      </div>
      )
    : null;

  // 0.96.0 (4.93.0): the box outside the photo: hers to enter, as a box not read, or to skip; never a Confirm or Change
  const hiddenAt = shownAt(notVisibleIds);
  const hidden = actions != null && notVisibleIds.length > 0 && replacing !== replaceKey && (correcting == null || !open.includes(correcting))
    ? (
      <div className='flex flex-wrap gap-2' data-chart-not-visible-answers=''>
        {onEnterDay != null && dated && (
          <button type='button' className={btn.primary} disabled={!can} onClick={() => onEnterDay({ date: day.date!, candidateIds: notVisibleIds })}>{tx('chart.enterIt')}</button>
        )}
        <button type='button' className={btn.ghost} disabled={!can} onClick={() => { act(notVisibleIds, () => actions.dismiss(notVisibleIds, 'skip', hiddenAt)); }}>{tx('skip')}</button>
      </div>
      )
    : null;

  // 0.87.0 (4.77.0, D110): the box the chart marks unsure, its own card: one answer covers this box's asks only
  const askAt = shownAt(askIds);
  const asked = askPvs.length > 0 && replacing !== replaceKey && (correcting == null || !open.includes(correcting))
    ? (
      <div data-chart-ask=''>
        <AskCard
          asks={askPvs} can={can} writes={can} undatedNote={false}
          onConfirm={(ids, stamps) => { if (actions != null) act(ids, () => stamps.length > 0 ? actions.confirm(ids, askAt, undefined, stamps) : actions.confirm(ids, askAt)); }}
          onCorrect={(id, correction, stamps) => { if (actions != null) act([id], () => stamps.length > 0 ? actions.correct(id, correction, askAt, undefined, stamps) : actions.correct(id, correction, askAt)); }}
          onSkip={(ids) => { if (actions != null) act(ids, () => actions.dismiss(ids, 'skip', askAt)); }}
          onEnter={actions != null && onEnterDay != null && dated ? (ids) => onEnterDay({ date: day.date!, candidateIds: ids }) : null}
        />
      </div>
      )
    : null;

  // 0.88.0 (4.78.0, D97): the box's sticker, its swatch on its own line with its own answers (never the codes' Confirm),
  // confirmed or changed with the stamp in `stampsShown`, the box's crop below
  const stampPvs = stampViews;
  const openStamps = stampPvs.filter((pv) => pv.state === 'open' && !cmcConversation.isUndatedGridValue(pv.item.content)).map((pv) => pv.candidateId);
  const stampAt = shownAt(openStamps);
  const stampLines = stampPvs.length > 0 && replacing !== replaceKey && (correcting == null || !open.includes(correcting))
    ? (
      <div className='space-y-2' data-chart-day-stamps=''>
        {stampPvs.map((pv) => {
          const s = stampOf(pv.item.content.proposal);
          const id = pv.candidateId;
          const answerable = actions != null && openStamps.includes(id);
          return (
            <div key={id} data-chart-stamp={id}>
              <p className='flex flex-wrap items-center gap-2 text-sm'>
                <span>{tx('stamp.line', { stamp: s != null ? stampLabel(s.method, s.stamp) : lineText(pv.item.content) })}</span>
                {s != null && <StampSwatch method={s.method} stamp={s.stamp} named={false} size={24} />}
              </p>
              {pv.state === 'confirmed' && <p className={small}>{tx('state.confirmed')}</p>}
              {pv.state === 'corrected' && <p className={small}>{tx('state.corrected')}</p>}
              {answerable && correcting === id && pv.item.content.proposal != null && (
                <ValueCorrectionEditor
                  proposal={pv.item.content.proposal}
                  busy={busy}
                  onSubmit={(correction) => { act([id], () => actions!.correct(id, correction, stampAt, undefined, [id])); }}
                  onCancel={() => setCorrecting(null)}
                />
              )}
              {answerable && correcting !== id && (
                <div className='mt-1 flex flex-wrap gap-2'>
                  <button type='button' className={btn.primary} disabled={!can || !dated} data-stamp-confirm={id} onClick={() => { act([id], () => actions!.confirm([id], stampAt, undefined, [id])); }}>{handOver != null ? tx('handOver.send', { name: who }) : tx('stamp.confirm')}</button>
                  <button type='button' className={btn.outline} disabled={!can || !dated} data-stamp-change={id} onClick={() => setCorrecting(id)}>{tx('ask.changeStamp')}</button>
                  <button type='button' className={btn.ghost} disabled={!can} data-stamp-skip={id} onClick={() => { act([id], () => actions!.dismiss([id], 'skip', stampAt)); }}>{tx('stamp.skip')}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      )
    : null;

  return (
    <section className={cx(card, 'space-y-3')} aria-label={title} data-chart-day={`${cycle.id}:${day.day}`}>
      <p className='text-sm font-semibold'>{title}</p>
      <div>
        <p className={cx(small, 'font-semibold')}>{handOver != null ? tx('handOver.read') : tx('chart.read')}</p>
        <ul className='mt-1 space-y-1'>
          {read.map((pv) => {
            const c = pv.item.content;
            const item = c.proposal != null ? itemLabel(c.proposal.itemKey) : null;
            const value = c.proposal != null ? proposalText(c.proposal) : null;
            return (
              <li key={pv.candidateId} className='text-sm' data-candidate={pv.candidateId}>
                <span className='font-medium'>{lineText(c)}</span>
                {item != null && value != null && <span className={cx(small, 'block')}>{tx('wouldSave', { item, value })}</span>}
                {frequencyMissing(c) && <span className='block text-xs font-medium text-amber-700 dark:text-amber-400' data-no-frequency=''>{tx('grid.noFrequency')}</span>}
                {pv.state === 'confirmed' && <span className={cx(small, 'block')}>{tx('state.confirmed')}</span>}
                {pv.state === 'corrected' && <span className={cx(small, 'block')}>{tx('state.corrected')}</span>}
                {pv.state === 'skipped' && handOver?.sent?.has(pv.candidateId) === true && <span className={cx(small, 'block')} data-hand-over-sent=''>{tx('handOver.sent', { name: who })}</span>}
              </li>
            );
          })}
          {notReadPvs.map((pv) => (
            <li key={pv.candidateId} className='text-sm' data-candidate={pv.candidateId}>
              {tx('chart.notReadLine', { line: lineText(pv.item.content) })}
              {boxMismatchText(pv.item.content) != null && <span className='block text-xs font-medium text-amber-700 dark:text-amber-400' data-box-mismatch=''>{boxMismatchText(pv.item.content)}</span>}
            </li>
          ))}
          {notVisiblePvs.map((pv) => (
            <li key={pv.candidateId} className='text-sm' data-candidate={pv.candidateId} data-chart-not-visible=''>
              {tx('chart.notVisibleLine', { line: lineText(pv.item.content) })}
            </li>
          ))}
        </ul>
      </div>
      {notVisiblePvs.length > 0 && <p className='text-xs font-medium text-amber-700 dark:text-amber-400'>{handOver != null ? tx('handOver.notVisible') : tx('reason.not-visible')}</p>}
      {state === 'incomplete' && <p className='text-xs font-medium text-amber-700 dark:text-amber-400' data-chart-partly=''>{tx('grid.partly')}</p>}
      {state === 'unread' && notReadPvs.length > 0 && <p className='text-xs font-medium text-amber-700 dark:text-amber-400'>{handOver != null ? tx('handOver.unread') : tx('chart.unread')}</p>}
      {day.relation === 'differs' && <p className='text-sm'>{handOver != null ? tx('handOver.differs', { name: who }) : tx('chart.differs')}</p>}
      {day.relation === 'same' && <p className='text-sm'>{handOver != null ? tx('handOver.same', { name: who }) : tx('chart.same')}</p>}
      {undated && <p className={small} data-chart-undated=''>{tx('chart.undatedValues')}</p>}
      {!dated && !undated && <p className={small}>{askRowDays ? tx('chart.undatedValues') : tx('chart.rowUndated', { row: cycle.title ?? '' })}</p>}
      {answers}
      {intercourse}
      {stampLines}
      {unread}
      {hidden}
      {asked}
      {answers == null && intercourse == null && unread == null && hidden == null && asked == null && openStamps.length === 0 && !undated && day.relation !== 'same' && <p className={small}>{tx('chart.nothingLeft')}</p>}
      {notice != null && <p className='text-sm' role='status'>{notice}</p>}
      {texts.map((t) => <p key={t} className='text-sm text-red-700 dark:text-red-400' role='alert'>{t}</p>)}
      {showCrop && (
        <AnchoredDocumentView
          source={sourceOf(dayRef?.attachmentId ?? undefined)}
          anchor={dayRef?.anchor != null ? { page: dayRef.anchor.page, bbox: dayRef.anchor.bbox } : null}
          label={label}
          loadPdfJs={loadPdfJs}
          pdfOptions={pdfOptions}
        />
      )}
      <div className='flex flex-wrap gap-2'>
        <button type='button' className={btn.ghost} disabled={!hasPrevious} onClick={onPrevious}>{tx('chart.previous')}</button>
        <button type='button' className={btn.ghost} disabled={!hasNext} onClick={onNext}>{tx('chart.next')}</button>
      </div>
    </section>
  );
}
