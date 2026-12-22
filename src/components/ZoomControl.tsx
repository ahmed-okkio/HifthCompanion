'use client';
import { useI18n } from '@/components/I18nProvider';

/** The desktop zoom control (50%–200%, step 10; the percentage resets it). A column, or a row in the open side panel. Extracted from
 *  AnnotationCanvas so single mode and the M4 spread shell render the same control — in spread
 *  one instance scales BOTH pages (F3). */
export default function ZoomControl({
  zoom,
  onZoomOut,
  onZoomIn,
  onReset,
}: {
  zoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
}) {
  const { t, fmtNum } = useI18n();
  return (
    <div
      data-testid="zoom-control"
      aria-label={t('reader.zoomControls')}
      className="hidden select-none flex-col-reverse items-center justify-center lg:flex group-data-open/view:flex-row"
    >
      <button
        type="button"
        aria-label={t('reader.zoomOut')}
        onClick={onZoomOut}
        disabled={zoom <= 50}
        className="btn btn-ghost btn-icon group-data-open/view:w-8 group-data-open/view:min-w-8 text-heading-m"
      >
        −
      </button>

      <button
        type="button"
        aria-label={t('reader.resetZoom')}
        title={t('reader.resetZoom')}
        onClick={onReset}
        className="min-w-13 min-h-8 group-data-open/view:min-w-10 border-0 bg-transparent cursor-pointer text-center text-small font-semibold tabular-nums text-primary hover:text-green-600"
      >
        {fmtNum(zoom)}{t('analytics.percent')}
      </button>

      <button
        type="button"
        aria-label={t('reader.zoomIn')}
        onClick={onZoomIn}
        disabled={zoom >= 200}
        className="btn btn-ghost btn-icon group-data-open/view:w-8 group-data-open/view:min-w-8 text-heading-m"
      >
        +
      </button>
    </div>
  );
}
