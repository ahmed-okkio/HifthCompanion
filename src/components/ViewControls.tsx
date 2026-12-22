'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import ZoomControl from './ZoomControl';
import SpreadToggle from './SpreadToggle';
import { RecallButton } from './RecallCover';
import { LegendButton } from './LegendModal';

/** Desktop zoom, single/double page and symbol guide. They live in ReaderShell's side column, not
 *  under the page, so the page gets that height; the canvas owns the zoom, hence the portal. */
export default function ViewControls({ page, spread, basePath, ...zoom }: React.ComponentProps<typeof ZoomControl> & {
  page: number; spread: boolean; basePath?: string;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ReaderShell's DOM node; it only exists after commit
    setSlot(document.getElementById('view-controls-portal'));
  }, []);
  return slot && createPortal(
    <>
      <ZoomControl {...zoom} />
      <SpreadToggle page={page} active={spread} basePath={basePath} />
      {!basePath && <RecallButton page={page} />}
      <LegendButton />
    </>,
    slot,
  );
}
