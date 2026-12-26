'use client';

import { postNote } from '@/lib/tracker/actions';
import { useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { fmtRecent } from '@/lib/i18n/dates';
import { type NoteWithAuthor } from '@/lib/services/membershipNotes';
import { useSynced, ActionButton, SectionTitle, EmptyState, Avatar, PagedList, vt, vtName } from './ui';

/** Shared membership notes thread (G1/G2/G3): composer on top, newest first. */
export default function NotesThread({
  membershipId,
  initial,
}: {
  membershipId: string;
  initial: NoteWithAuthor[];
}) {
  const { t, fmtNum } = useI18n();
  const [notes, setNotes] = useSynced(initial);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  async function handlePost() {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const note = await postNote(membershipId, body);
      vt(() => setNotes((p) => [note, ...p]));
      setBody('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <SectionTitle trailing={notes.length > 0 && <span className="badge badge-muted">{fmtNum(notes.length)}</span>}>
        {t('thread.title')}
      </SectionTitle>
      <div className="flex gap-2 items-end">
        <input value={body} onChange={(e) => setBody(e.target.value)}
               onKeyDown={(e) => e.key === 'Enter' && handlePost()}
               placeholder={t('thread.placeholder')} className="input flex-1" />
        <ActionButton onClick={handlePost} disabled={!body.trim() || busy} className="btn btn-primary btn-lg">
          {t('notes.post')}
        </ActionButton>
      </div>
      {notes.length === 0 && <EmptyState>{t('thread.empty')}</EmptyState>}
      <PagedList items={notes} loadMoreLabel={t('grade.loadMore')} render={(n) => <NoteCard key={n.id} note={n} />} />
    </div>
  );
}

/** One note card — also rendered inline in the student's Log feed. */
export function NoteCard({ note: n }: { note: NoteWithAuthor }) {
  const { locale } = useI18n();
  const name = `${n.first_name ?? ''} ${n.last_name ?? ''}`.trim() || `#${n.author_id.slice(0, 6)}`;
  return (
    <div className="card flex gap-3 py-3 px-4"
      // eslint-disable-next-line shadcn/no-inline-styles -- per-note view-transition name
      style={{ viewTransitionName: vtName('note', n.id) }}>
      <Avatar seed={name} size={32} />
      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold truncate text-primary">
            {name}
          </span>
          <span className="text-xs shrink-0 text-muted">
            {fmtRecent(n.created_at, locale)}
          </span>
        </div>
        <span dir="auto" className="text-sm text-secondary">{n.body}</span>
      </div>
    </div>
  );
}
