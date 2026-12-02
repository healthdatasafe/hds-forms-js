import { cmcConversation } from 'hds-lib';
import type { DocumentConversation, QuestionView } from 'hds-lib';

/** Today where she is, `YYYY-MM-DD` */
export function localToday (): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * The day to pre-fill in a `which-row-date` for its marked box: hds-lib `suggestedRowDays` (data-model 4.66.0, § A row's
 * pre-filled day; 0.77.0, it was computed here since D64). Rows of a chart are consecutive cycles: row n starts the day
 * after row n - 1 ends, once row n - 1's day is given and kept and its last box was read; `firstDay` (the day of column 1
 * the host was given) for the first asked row of the first page. Null otherwise, when the row would end after `today`,
 * for an answered question, or for the day that was not kept. She checks it on the crop and saves it, or changes it.
 */
export function suggestedRowDay (conv: DocumentConversation, question: QuestionView, today: string = localToday(), firstDay?: string | null): string | null {
  if (question.code !== cmcConversation.QUESTION_CODES.WHICH_ROW_DATE) return null;
  return cmcConversation.suggestedRowDays(conv, { today, firstDay: firstDay ?? null })[question.item.id] ?? null;
}

/** 0.81.0: where a row's pre-filled day comes from (`rowDaySourceOf`) */
export type RowDaySource =
  | { kind: 'printed'; printed: { dayOfMonth: number; month: number } }
  | { kind: 'first-day' }
  | { kind: 'after-row'; row: number };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function firstAskedRow (rows: cmcConversation.GridRow[]): cmcConversation.GridRow | null {
  // `gridRows` comes sorted by attachment id, then page, then row: a stable sort on (page, row) leaves the attachment id
  // to decide a tie, as hds-lib does
  return rows.filter((r) => r.question != null).sort((a, b) => (a.page ?? 1) - (b.page ?? 1) || a.row - b.row)
    .find((r) => (r.page ?? 1) === 1) ?? null;
}

/**
 * 0.81.0: where hds-lib ≥ 2.108.1 `suggestedRowDays` takes a row's day from, for the line that explains it: the day and
 * month written in its marked box (`printed`, `context.printedDate`, data-model 4.69.0: it wins over the rest); the first
 * day given for the chart (`first-day`, only for the first asked row of page 1, the rows in order: page, then row, the
 * attachment id deciding on one row of two attachments); else the day after row `row` ends (`after-row`). hds-lib does
 * not say which rule gave a day, so this mirrors its order; it says nothing of whether a day is pre-filled. Null for a
 * question that is not a row of the grid.
 */
export function rowDaySourceOf (conv: DocumentConversation, questionId: string, firstDay?: string | null): RowDaySource | null {
  const rows = cmcConversation.gridRows(conv);
  const r = rows.find((x) => x.question?.item.id === questionId);
  if (r == null || r.question == null) return null;
  const p = r.question.item.content.context?.printedDate;
  if (p != null && Number.isInteger(p.dayOfMonth) && Number.isInteger(p.month) && p.dayOfMonth >= 1 && p.dayOfMonth <= 31 && p.month >= 1 && p.month <= 12) {
    return { kind: 'printed', printed: { dayOfMonth: p.dayOfMonth, month: p.month } };
  }
  if (firstDay != null && ISO_DAY.test(firstDay) && r === firstAskedRow(rows)) return { kind: 'first-day' };
  return { kind: 'after-row', row: r.row - 1 };
}
