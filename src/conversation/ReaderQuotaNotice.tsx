import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { readerQuota } from 'hds-lib';
import type { ReaderQuotaState } from 'hds-lib';
import { dayText, tx } from './labels';
import { cx, muted } from './ui';

export interface ReaderQuotaNoticeProps {
  /** `useReaderQuota`'s state */
  quota: ReaderQuotaState | null | undefined;
  /**
   * What the control beside it starts: `picture` (a scan, a photo, a document that may be one) or `chart`. With `chart`, a
   * limit on charts alone withdraws it; with `picture` it is said, and nothing is withdrawn
   */
  what: 'chart' | 'picture';
  /** The control that starts it: shown while it is offered, in its place the reason when it is not */
  children?: ReactNode;
  /** What still works here is said (PDF reports with text; other documents while charts alone wait). Default true */
  stillReads?: boolean;
  /** Now (seconds); default: the device's time */
  nowS?: number;
  locale?: string;
  className?: string;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The lines a state says, in order; none when there is nothing to say (`available`, `unknown`) */
function linesOf (quota: ReaderQuotaState | null | undefined, opts: { stillReads: boolean; nowS: number; locale?: string }): string[] {
  if (quota == null) return [];
  if (quota.state === 'limited-soon') return [tx('quota.soon')];
  if (quota.state !== 'limited' && quota.state !== 'paused') return [];
  const chartsOnly = quota.state === 'limited' && readerQuota.allows(quota, 'picture');
  // charts alone wait: never the whole limit's words, other documents are still read
  const reason = chartsOnly
    ? tx('quota.limited.charts')
    : quota.state === 'paused'
      ? tx('quota.paused')
      : quota.reason === 'daily-limit' ? tx('quota.limited.daily') : quota.reason === 'monthly-limit' ? tx('quota.limited.monthly') : tx('quota.limited.service');
  const out = [reason];
  // a day, never an hour: the limit does not lift before it, a waiting document is promised nothing
  if (quota.until != null && quota.until > opts.nowS) {
    const day = isoDay(new Date(quota.until * 1000));
    if (day !== isoDay(new Date(opts.nowS * 1000))) out.push(tx('quota.notBefore', { day: dayText(day, opts.locale) }));
  }
  if (opts.stillReads) out.push(tx(chartsOnly ? 'quota.stillReads.other' : 'quota.stillReads.pdf'));
  return out;
}

/**
 * Why the Reader is not asked now, in the place of the control that would ask it (plan 128 phase Q): the reason and, when
 * known, from which day, announced politely. The control (`children`) comes back by itself when the limit lifts; when the one
 * that had the focus is withdrawn, the focus goes to the reason. `limited-soon` is a line beside the control. Nothing is said
 * while nothing is known. Once the engine says it reads again (`available`) after a limit, that is said too.
 */
export function ReaderQuotaNotice ({ quota, what, children, stillReads = true, nowS, locale, className }: ReaderQuotaNoticeProps) {
  const offered = readerQuota.allows(quota, what);
  const line = useRef<HTMLDivElement>(null);
  // whether the control holds the focus; React delivers no blur for an element it removes, so it is still true then
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (offered || !focused.current) return;
    focused.current = false;
    // only a focus lost with the control (the body's), never one she has since put elsewhere
    const at = document.activeElement;
    if (at == null || at === document.body) line.current?.focus();
  }, [offered]);

  // said again after a limit, only when the engine says so (a state that ended by itself is not known)
  const [seen, setSeen] = useState(quota?.state);
  const [again, setAgain] = useState<'no' | 'when-available' | 'said'>(quota?.state === 'limited' || quota?.state === 'paused' ? 'when-available' : 'no');
  if (seen !== quota?.state) {
    setSeen(quota?.state);
    if (quota?.state === 'limited' || quota?.state === 'paused') setAgain('when-available');
    else if (quota?.state === 'available') setAgain(again === 'when-available' ? 'said' : 'no');
    else if (again === 'said') setAgain('no');
  }
  // the device's day, moving while a time is said
  const [device, setDevice] = useState(() => Date.now() / 1000);
  const dated = quota?.until != null && nowS == null;
  useEffect(() => {
    if (!dated) return undefined;
    const id = setInterval(() => setDevice(Date.now() / 1000), 60_000);
    return () => clearInterval(id);
  }, [dated]);
  const lines = linesOf(quota, { stillReads, nowS: nowS ?? device, locale });
  return (
    <>
      {offered && children != null && (
        <div onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }}>{children}</div>
      )}
      {/* always there, so that what it says is announced when it appears */}
      <div
        ref={line}
        role='status'
        aria-live='polite'
        tabIndex={-1}
        className={cx(muted, lines.length > 0 || again === 'said' ? className : '', 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500')}
        {...(lines.length > 0 ? { 'data-reader-quota': quota?.state } : {})}
      >
        {lines.length > 0 ? lines.map((t) => <p key={t}>{t}</p>) : again === 'said' ? <p data-reader-quota='again'>{tx('quota.availableAgain')}</p> : null}
      </div>
    </>
  );
}
