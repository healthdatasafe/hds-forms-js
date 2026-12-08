import { localizeText } from 'hds-lib';
import { registry, stampChoices } from 'hds-feminine-cycle-ui';

/**
 * 0.88.0 (data-model 4.78.0, plan 128 D97): a box's stamp (sticker) a contact proposes, item `fertility-cycles-chart-stamp`.
 * Her app never confirms or corrects one it did not show her, its colour and the box's crop: every confirm or correct that
 * covers one passes it in `stampsShown` (hds-lib 2.122.0 refuses it otherwise), and a row's or a day's confirm of the codes
 * never names one.
 */
export const STAMP_ITEM_KEY = 'fertility-cycles-chart-stamp';

/** A proposed value (its content) that proposes a box's stamp */
export function isStampValue (content: Record<string, any> | null | undefined): boolean {
  return content?.proposal?.itemKey === STAMP_ITEM_KEY;
}

/** The stamp a proposal (or a correction) holds: its method and id; null when it holds none */
export function stampOf (proposal: { content?: any } | null | undefined): { method: string; stamp: string } | null {
  const c = proposal?.content;
  return typeof c?.method === 'string' && typeof c?.stamp === 'string' ? { method: c.method, stamp: c.stamp } : null;
}

/** The stamps among `candidateIds` of these proposed values (what a confirm that shows them passes as `stampsShown`) */
export function stampIdsOf (pvs: ReadonlyArray<{ candidateId: string; item: { content: Record<string, any> } }>, candidateIds: readonly string[]): string[] {
  const stamps = new Set(pvs.filter((pv) => isStampValue(pv.item.content)).map((pv) => pv.candidateId));
  return candidateIds.filter((id) => stamps.has(id));
}

/** A stamp's name in her language (the method's own label), else its id */
export function stampLabel (method: string, stamp: string): string {
  const rep = registry.get(method);
  const choice = rep != null ? stampChoices(rep).find((c) => c.id === stamp) : undefined;
  return (choice != null ? localizeText(choice.label as any) : null) || stamp;
}
