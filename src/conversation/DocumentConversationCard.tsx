import { useEffect, useMemo, useRef, useState } from 'react';
import { cmcConversation } from 'hds-lib';
import type { ConversationAlert, DocumentConversation, ProposedValueView } from 'hds-lib';
import type { AnchoredDocumentSource } from './AnchoredDocumentView';
import { AskCard } from './AskCard';
import type { PdfJsLike } from './pdfjs';
import { boxMismatchText, gridRowKey, isPartlyRead, lineText, notRead, notReadText, notVisibleText, noticeText, pictureText, tx, valueDayText } from './labels';
import { QuestionCard, type QuestionAnswer } from './QuestionCard';
import { suggestedRowDay } from './rowDaySuggestion';
import { conversationProgress } from './nextStep';
import { TaskStatusLine } from './ConversationBubbles';
import type { ConversationViewer } from './answers';
import { AnchoredDocumentView } from './AnchoredDocumentView';
import { anchorOn, batchCandidates, isWritten, rowBlock, shownAtOf, undatedTwinsOf } from './rowBlock';
import { ValueLine, ValueReview } from './ValueParts';
import { confirmsValues, useConversationRun, type ConversationActions } from './conversationRun';
import { ManagedLine } from './ManagedLine';
import { isStampValue } from './stamps';
import type { RememberNameOptions } from './otherNames';
import { btn, card, cx, muted, small } from './ui';

export type { ConversationOutcome, ConversationActions } from './conversationRun';

export interface DocumentConversationCardProps {
  /** hds-lib `conversationOf(items, about)` */
  conversation: DocumentConversation;
  /** The latest `task-status` alert of the document (hds-lib `taskStatusOf`, R4), null before the first */
  status: ConversationAlert | null;
  /** When she shared it (seconds): how long the contact has been silent, while there is no `status` */
  sentAt?: number | null;
  /** The notices about this document */
  notices?: ConversationAlert[];
  /** The engines vouched for this relationship's app (hds-lib `vouchedEnginesFor`, R9) */
  engines: readonly string[];
  /** The document's title, as the host names documents */
  title: string;
  contactName: string;
  /** Her copy of the document's file, by attachment id (the host builds the URL with its read token) */
  sourceOf: (attachmentId?: string) => AnchoredDocumentSource | null;
  /** null: shown read-only */
  actions: ConversationActions | null;
  /**
   * Whose app shows it: hers (default) or a contact's, always read-only (its `actions` are ignored); the state of the
   * work then reads as the contact's own ("Waiting for Anna's answers"), the questions and values as she was asked them
   */
  viewer?: ConversationViewer;
  /** Her name, for a contact's app */
  personName?: string | null;
  /** "This is not my document" when no `is-this-yours` was asked: the host takes the document back (its standard unshare) */
  onNotMyDocument?: () => void;
  /** The title opens the whole document (the host's viewer) */
  onOpenDocument?: () => void;
  locale?: string;
  loadPdfJs?: () => Promise<PdfJsLike>;
  pdfOptions?: Record<string, unknown>;
  className?: string;
  /** Replaces the card's own surface classes (border, background, text colour), so it looks like the host's cards */
  surfaceClassName?: string;
  /** "Remember this name" on her own "Yes, it is mine" (`QuestionCard`); off by default, never in a contact's app */
  rememberName?: RememberNameOptions | null;
}

/**
 * One document's conversation with a contact, for any relationship: the state of the work, its notices, the
 * questions with their context, and the values read from the document. A value opens "Can you confirm this value is
 * XYZ?" with her document zoomed and highlighted on where it is printed (zoom out for the context, back to the
 * value), then Confirm or Correct (the item's own field). "Confirm all" covers the values read clearly. Nothing is
 * confirmable before she says the document is hers when the contact asked; a value the contact cannot propose
 * (R9) or that waits for an answer says why. Presentational: the host reads, writes and refreshes (`actions`).
 */
export function DocumentConversationCard ({
  conversation: conv, status, sentAt, notices = [], engines, title, contactName, sourceOf, actions: givenActions, onNotMyDocument, onOpenDocument,
  viewer = 'person', personName, locale, loadPdfJs, pdfOptions, className, surfaceClassName, rememberName
}: DocumentConversationCardProps) {
  // a contact's app never answers for her
  const actions = viewer === 'contact' ? null : givenActions;
  const shownAt = useMemo(() => shownAtOf(conv), [conv]);
  const { busy, message, setMessage, run } = useConversationRun();
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [looking, setLooking] = useState<string | null>(null);

  // an open review closes when its value changed meanwhile (a re-read by the contact)
  const reviewed = reviewing != null ? conv.proposedValues.find((p) => p.candidateId === reviewing) ?? null : null;
  const reviewedKey = reviewed != null ? `${reviewed.item.id}:${reviewed.item.modified}` : null;
  const openedKey = useRef<string | null>(null);
  useEffect(() => {
    if (reviewing == null) { openedKey.current = null; return; }
    if (openedKey.current == null) { openedKey.current = reviewedKey; return; }
    if (reviewedKey !== openedKey.current) {
      setReviewing(null);
      setCorrecting(false);
      setMessage(tx('updated'));
    }
  }, [reviewing, reviewedKey, setMessage]);

  const can = actions != null && busy == null;
  // a managed session never confirms or corrects (`canConfirm: false`)
  const writes = can && confirmsValues(actions);
  const boxAnchor = (pv: ProposedValueView) => anchorOn(pv.item.content.anchor, pv.item.content.about);
  const workStatus = status?.hds?.status as string | undefined;
  const done = workStatus === 'done';
  const identityQ = conv.questions.filter((q) => q.code === 'is-this-yours');
  const docQuestions = conv.questions.filter((q) => q.code !== 'is-this-yours' && q.item.content.candidateId == null);
  const valueQuestions = conv.questions.filter((q) => q.item.content.candidateId != null);
  const blockOpts = { status: workStatus ?? null };
  const batch = batchCandidates(conv, engines, blockOpts);
  const pvOf = (candidateId: unknown): ProposedValueView | null => conv.proposedValues.find((p) => p.candidateId === candidateId) ?? null;
  // a replaced value is shown once, through what replaced it
  // 0.87.1: nor the undated twin of a box proposed again on its day
  const twins = undatedTwinsOf(conv);
  const shownValues = conv.proposedValues.filter((p) => p.state !== 'replaced' && !twins.has(p.candidateId));
  // the same total as the status bubble above (B-2026-11-27-32)
  const picture = pictureText(conv, conversationProgress(conv, engines, { status: workStatus ?? null }).values);
  const notReadBoxes = notReadText(conv);
  // 0.96.0 (data-model 4.93.0): the boxes outside the photo, their own line (never in "not read")
  const notVisibleBoxes = notVisibleText(conv);
  const writtenRows = new Set(conv.proposedValues.filter((p) => isWritten(conv, p)).map((p) => gridRowKey(p.item.content)));
  // the contact's `counts` also count the values of rows not dated yet: once her conversation lists values or questions,
  // the status bubble's own total is the one she reads, the card says only the state (B-2026-11-27-8)
  const counts = viewer === 'person' && (conv.proposedValues.length > 0 || conv.questions.length > 0) ? null : status?.hds?.counts;
  const answerQ = (questionId: string) => (a: QuestionAnswer) => {
    if (actions != null) run('q:' + questionId, () => actions.answer(questionId, a, shownAt));
  };
  // 0.87.0 (data-model 4.77.0): a box the chart marks unsure has one card, on its first open part; answerable once the
  // contact waits for her answers and the document is hers (as any value)
  const askReady = (workStatus === 'awaiting-answers' || workStatus === 'done') && conv.identity !== 'open';
  const askCardOf = new Map<string, ProposedValueView[]>();
  const asked = new Set<string>();
  for (const pv of shownValues) {
    if (pv.state !== 'open' || !cmcConversation.isAsk(pv.item.content) || asked.has(pv.candidateId)) continue;
    const box = cmcConversation.askBoxOf(conv, pv).filter((p) => p.state === 'open' && !twins.has(p.candidateId));
    for (const p of box) asked.add(p.candidateId);
    askCardOf.set(pv.candidateId, box);
  }

  return (
    <section className={cx(surfaceClassName ?? card, className)} aria-label={title} data-about={conv.about}>
      <div className='flex items-start gap-3'>
        <div className='min-w-0 flex-1'>
          <h3 className='break-words text-base font-semibold'>
            {onOpenDocument != null ? <button type='button' className='text-left underline-offset-2 hover:underline' onClick={onOpenDocument}>{title}</button> : title}
          </h3>
          <TaskStatusLine status={workStatus ?? null} errorCode={status?.hds?.errorCode} counts={counts} progress={status?.hds?.progress} contactName={contactName} viewer={viewer} personName={personName} sinceS={status?.time ?? sentAt} locale={locale} />
        </div>
      </div>

      {notices.map((n) => <p key={n.alertEventId} className={cx(muted, 'mt-2')}>{noticeText(String(n.hds.code), contactName)}</p>)}
      {conv.identity === 'not-mine' && <p className={cx(muted, 'mt-2')}>{tx('block.not-mine')}</p>}
      {message != null && <p className='mt-2 text-sm text-red-700 dark:text-red-400' role='alert'>{message}</p>}

      <div className='mt-3 space-y-3'>
        {identityQ.map((q) => (
          <QuestionCard
            key={q.item.id} question={q} contactName={contactName} sourceOf={sourceOf} busy={busy != null} canUndoMatch={!done}
            onAnswer={actions != null ? answerQ(q.item.id) : null} locale={locale} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
            rememberName={viewer === 'person' ? rememberName : null}
          />
        ))}
        {conv.identity !== 'not-mine' && docQuestions.map((q) => (
          <QuestionCard key={q.item.id} question={q} contactName={contactName} sourceOf={sourceOf} busy={busy != null} canChangeDay={!done && !writtenRows.has(gridRowKey(q.item.content) ?? '')} suggestedDay={suggestedRowDay(conv, q)} conversation={conv} onAnswer={actions != null ? answerQ(q.item.id) : null} locale={locale} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions} />
        ))}
        {conv.identity !== 'not-mine' && valueQuestions.map((q) => (
          <QuestionCard key={q.item.id} question={q} about={pvOf(q.item.content.candidateId)} contactName={contactName} sourceOf={sourceOf} busy={busy != null} onAnswer={actions != null ? answerQ(q.item.id) : null} locale={locale} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions} />
        ))}
      </div>

      {conv.identity !== 'not-mine' && shownValues.length > 0 && (
        <>
          <h4 className='mt-4 text-sm font-semibold'>{tx('proposedTitle')}</h4>
          <ManagedLine actions={actions} className={cx(small, 'mt-1')} />
          {viewer === 'person' && picture != null && <p className={cx(small, 'mt-1')} data-picture-count=''>{picture}</p>}
          {notReadBoxes != null && <p className={cx(small, 'mt-1')} data-not-read-count=''>{notReadBoxes}</p>}
          {notVisibleBoxes != null && <p className={cx(small, 'mt-1')} data-not-visible-count=''>{notVisibleBoxes}</p>}
          {batch.length > 1 && actions != null && (
            <button type='button' className={cx(btn.primary, 'mt-2 w-full')} disabled={!writes} onClick={() => run('batch', () => actions.confirm(batch.map((p) => p.candidateId), shownAt))}>
              {tx('confirmAll', { n: batch.length })}
            </button>
          )}
          <ul className='mt-2 space-y-2'>
            {shownValues.map((pv) => {
              const block = rowBlock(conv, pv, engines, blockOpts);
              const written = isWritten(conv, pv);
              const open = reviewing === pv.candidateId && !written;
              return (
                <li key={pv.item.id} className='rounded-md border border-gray-200 p-3 dark:border-gray-700' data-candidate={pv.candidateId}>
                  <ValueLine pv={pv} block={block} written={written} contactName={contactName} day={valueDayText(pv, conv.proposedValues, locale, conv)} partly={isPartlyRead(pv.item.content, conv)} />
                  {viewer === 'person' && askCardOf.has(pv.candidateId) && (
                    <div className='mt-2' data-ask-of={pv.candidateId}>
                      <AskCard
                        asks={askCardOf.get(pv.candidateId)!} can={can && askReady} writes={writes && askReady}
                        onConfirm={(ids, stamps) => { if (actions != null) run('k:' + pv.candidateId, () => stamps.length > 0 ? actions.confirm(ids, shownAt, undefined, stamps) : actions.confirm(ids, shownAt)); }}
                        onCorrect={(id, c, stamps) => { if (actions != null) run('k:' + pv.candidateId, () => stamps.length > 0 ? actions.correct(id, c, shownAt, undefined, stamps) : actions.correct(id, c, shownAt)); }}
                        onSkip={(ids) => { if (actions != null) run('k:' + pv.candidateId, () => actions.dismiss(ids, 'skip', shownAt)); }}
                        sourceOf={sourceOf} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
                      />
                    </div>
                  )}
                  {!open && !written && (pv.state === 'open' || pv.state === 'skipped') && actions != null && !cmcConversation.isAsk(pv.item.content) && (
                    <div className='mt-2 flex flex-wrap gap-2'>
                      {block == null && <button type='button' className={btn.outline} disabled={!can} onClick={() => { setReviewing(pv.candidateId); setCorrecting(false); setMessage(null); }}>{tx('review')}</button>}
                      {block == null && pv.item.content.status === 'clear' && <button type='button' className={btn.primary} disabled={!writes} onClick={() => run('c:' + pv.candidateId, () => actions.confirm([pv.candidateId], shownAt))}>{tx('confirm')}</button>}
                      {(pv.item.content.status === 'kept-aside' || pv.item.content.status === 'unmapped') && pv.item.content.requestKey != null && (
                        <button type='button' className={btn.outline} disabled={!can} onClick={() => run('r:' + pv.candidateId, () => actions.dismiss([pv.candidateId], 'request-item', shownAt))}>{tx('requestItem')}</button>
                      )}
                      {pv.state === 'open' && <button type='button' className={btn.ghost} disabled={!can} onClick={() => run('s:' + pv.candidateId, () => actions.dismiss([pv.candidateId], 'skip', shownAt))}>{tx('skip')}</button>}
                    </div>
                  )}
                  {viewer === 'person' && notRead(pv.item.content) && (
                    <>
                      {boxMismatchText(pv.item.content, locale) != null && <p className='mt-1 text-xs font-medium text-amber-700 dark:text-amber-400' data-box-mismatch=''>{boxMismatchText(pv.item.content, locale)}</p>}
                      <button type='button' className={btn.link} aria-expanded={looking === pv.candidateId} onClick={() => setLooking(looking === pv.candidateId ? null : pv.candidateId)}>
                        {looking === pv.candidateId ? tx('hideDocument') : tx('seeOnDocument')}
                      </button>
                      {looking === pv.candidateId && (
                        <AnchoredDocumentView
                          source={sourceOf(boxAnchor(pv)?.attachmentId)} anchor={boxAnchor(pv)} label={lineText(pv.item.content)}
                          loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
                        />
                      )}
                    </>
                  )}
                  {!written && pv.state === 'duplicate' && block == null && actions != null && !isStampValue(pv.item.content) && (
                    <div className='mt-2 flex flex-wrap gap-2'>
                      <button type='button' className={btn.outline} disabled={!writes} onClick={() => run('a:' + pv.candidateId, () => actions.confirm([pv.candidateId], shownAt))}>{tx('addAnyway')}</button>
                    </div>
                  )}
                  {open && (
                    <ValueReview
                      pv={pv} sourceOf={sourceOf} busy={busy != null} correcting={correcting} loadPdfJs={loadPdfJs} pdfOptions={pdfOptions}
                      onConfirm={() => actions != null && run('c:' + pv.candidateId, () => isStampValue(pv.item.content) ? actions.confirm([pv.candidateId], shownAt, undefined, [pv.candidateId]) : actions.confirm([pv.candidateId], shownAt), () => setReviewing(null))}
                      onCorrect={() => setCorrecting(true)}
                      onSubmitCorrection={(c) => actions != null && run('x:' + pv.candidateId, () => isStampValue(pv.item.content) ? actions.correct(pv.candidateId, c, shownAt, undefined, [pv.candidateId]) : actions.correct(pv.candidateId, c, shownAt), () => { setReviewing(null); setCorrecting(false); })}
                      onCancelCorrection={() => setCorrecting(false)}
                      onDuplicate={() => actions != null && run('d:' + pv.candidateId, () => actions.dismiss([pv.candidateId], 'duplicate', shownAt), () => setReviewing(null))}
                      onClose={() => { setReviewing(null); setCorrecting(false); }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {actions != null && conv.identity !== 'not-mine' && !done && (identityQ.length > 0 || onNotMyDocument != null) && (
        <div className='mt-3 flex justify-end'>
          <button
            type='button' className={btn.ghost} disabled={!can}
            onClick={() => {
              const q = identityQ.find((x) => x.answerable);
              if (q != null) answerQ(q.item.id)({ action: 'not-mine' });
              else onNotMyDocument?.();
            }}
          >
            {tx('notMyDocument')}
          </button>
        </div>
      )}
    </section>
  );
}
