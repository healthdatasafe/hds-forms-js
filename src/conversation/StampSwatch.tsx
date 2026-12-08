import { registry, stampChoices, RepresentationCell } from 'hds-feminine-cycle-ui';
import { stampLabel } from './stamps';
import { cx } from './ui';

/** 0.88.0: a box's stamp drawn as the method's chart draws it, with its name beside it (never its colour alone) */
export function StampSwatch ({ method, stamp, size = 24, named = true, className }: { method: string; stamp: string; size?: number; named?: boolean; className?: string }) {
  const rep = registry.get(method);
  const choice = rep != null ? stampChoices(rep).find((c) => c.id === stamp) : undefined;
  return (
    <span className={cx('inline-flex items-center gap-1 align-middle', className)} data-stamp-swatch={stamp}>
      {rep != null && choice != null && (
        <span aria-hidden='true' className='inline-block' style={{ width: size, height: size }}>
          <RepresentationCell representationId={method} input={choice.input} size={size} />
        </span>
      )}
      {named && <span className='text-sm'>{stampLabel(method, stamp)}</span>}
    </span>
  );
}
