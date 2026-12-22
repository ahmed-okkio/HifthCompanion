'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SETS_ENABLED } from '@/lib/features';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/query/useQuery';
import type { AnnotationSet } from '@/types';
import { createAnnotationSet, updateAnnotationSet, deleteAnnotationSet } from '@/lib/services/annotationSets';
import { useI18n } from '@/components/I18nProvider';
import { createClient } from '@/lib/supabase/client';
import { qk } from '@/lib/query/keys';
import { localizeDigits } from '@/lib/i18n/config';
import { Sk } from '@/components/Skeleton';
import QueryFallback from '@/components/QueryFallback';

/**
 * The caller's own sets, read in the browser (PRD 0016 E1, RLS boundary). Scoped by
 * user_id: the teacher-shared-set RLS policy widens SELECT to students' shared sets,
 * which belong on /shared, not here.
 */
export async function fetchSets(): Promise<AnnotationSet[]> {
  const sb = createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return [];
  const { data, error } = await sb
    .from('annotation_sets')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** /sets screen: static header + footer, data section via TanStack Query. */
export default function SetsScreen() {
  const { t, locale } = useI18n();
  const router = useRouter();
  // Client-side: the SW serves this shell without hitting the proxy.
  useEffect(() => { if (!SETS_ENABLED) router.replace('/reader'); }, [router]);
  const q = useQuery({ queryKey: qk.sets, queryFn: fetchSets, enabled: SETS_ENABLED });
  if (!SETS_ENABLED) return null;
  return (
    <>
      <main className="max-w-3xl mx-auto px-4 py-8 sm:py-10 animate-fade-in w-full overflow-y-auto h-full">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-bold text-primary">{t('sets.pageTitle')}</h1>
            <p className="text-xs mt-1 text-muted">{t('sets.pageSubtitle')}</p>
          </div>
          {q.data ? (
            <span className="badge">{t('sets.countBadge').replace('{count}', localizeDigits(q.data.length, locale))}</span>
          ) : <Sk w={64} h={24} r={999} />}
        </div>
        <SetsList sets={q.data} fallback={<QueryFallback q={q} skeleton={<SetsSkeleton />} />} />
      </main>
      <footer className="w-full text-center text-xs tracking-wider uppercase border-t py-2 text-muted border-subtle bg-surface-app">
        {t('home.footer')}
      </footer>
    </>
  );
}

function SetsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2, 3].map((i) => <Sk key={i} h={64} r={16} />)}
    </div>
  );
}

/** The create row is always rendered (shell primary action, C3); the rows wait for data. */
export function SetsList({ sets, fallback }: { sets: AnnotationSet[] | undefined; fallback?: React.ReactNode }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  // E9: write the cache in place, then refetch to reconcile with the server.
  const setSets = (next: AnnotationSet[]) => {
    qc.setQueryData(qk.sets, next);
    void qc.invalidateQueries({ queryKey: qk.sets });
  };
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  async function handleCreateSet() {
    if (!newName.trim()) return;
    try {
      const newSet = await createAnnotationSet(newName);
      setSets([newSet, ...(qc.getQueryData<AnnotationSet[]>(qk.sets) ?? [])]);
      setNewName('');
    } catch (error) {
      console.error('Error creating set:', error);
    }
  }

  async function handleRenameSet(id: string) {
    if (!editName.trim()) return;
    try {
      await updateAnnotationSet(id, editName);
      setSets((sets ?? []).map(s => s.id === id ? { ...s, name: editName.trim() } : s));
      setEditingId(null);
    } catch (error) {
      console.error('Error renaming set:', error);
    }
  }

  async function handleDeleteSet(id: string) {
    if (!confirm(t('sets.confirmDelete'))) return;
    try {
      await deleteAnnotationSet(id);
      setSets((sets ?? []).filter(s => s.id !== id));
    } catch (error) {
      console.error('Error deleting set:', error);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Create new set */}
      <div className="card flex gap-2 items-center px-4 py-3">
        <input
          value={newName}
          onChange={e => setNewName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleCreateSet()}
          placeholder={t('sets.newSetNamePlaceholder')}
          className="input flex-1 min-w-0"
        />
        <button onClick={handleCreateSet}
                disabled={!newName.trim()}
                className="btn btn-primary btn-lg flex items-center gap-1 shrink-0">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          <span className="sm:inline">{t('common.create')}</span>
        </button>
      </div>

      {!sets ? fallback : <>
      {/* Empty state */}
      {sets.length === 0 && (
        <div className="card text-center animate-fade-in px-6 py-10 text-muted">
          <div className="flex justify-center mb-3 text-success">
            <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
            </svg>
          </div>
          <p className="text-sm font-medium">{t('sets.noneYetTitle')}</p>
          <p className="text-xs mt-1">{t('sets.noneYetHint')}</p>
        </div>
      )}

      {/* Set items */}
      {sets.map((set, i) => (
        <div key={set.id}
             className="card group animate-fade-in px-4 py-3"
             // eslint-disable-next-line shadcn/no-inline-styles -- staggered per-row delay
             style={{ animationDelay: `${i * 50}ms` }}>
          {/* Top row: name / edit-input */}
          {editingId === set.id ? (
            <div className="flex gap-2 items-center">
              <input
                autoFocus
                value={editName}
                onChange={e => setEditName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleRenameSet(set.id);
                  if (e.key === 'Escape') setEditingId(null);
                }}
                className="input input-sm flex-1 min-w-0 min-h-11"
              />
              <div className="flex gap-1 flex-shrink-0">
                <button onClick={() => handleRenameSet(set.id)}
                        className="btn btn-ghost btn-lg flex items-center gap-1 text-green-600">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  {t('common.save')}
                </button>
                <button onClick={() => setEditingId(null)}
                        className="btn btn-ghost btn-lg flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-2 h-2 rounded-full flex-shrink-0 bg-accent" />
                <span className="font-medium text-sm truncate text-primary">
                  {set.name}
                </span>
                {set.is_default && (
                  <span className="badge flex-shrink-0 text-meta">{t('sets.default')}</span>
                )}
              </div>
              {/* Always visible on touch (hover: none); hover-reveal on pointer devices */}
              <div className="sets-actions flex gap-1 flex-shrink-0">
                <button
                  onClick={() => { setEditingId(set.id); setEditName(set.name); }}
                  className="btn btn-ghost btn-lg flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                  <span className="hidden sm:inline">{t('sets.rename')}</span>
                </button>
                {!set.is_default && (
                  <button onClick={() => handleDeleteSet(set.id)}
                          className="btn btn-danger-ghost btn-lg flex items-center gap-1">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    <span className="hidden sm:inline">{t('common.delete')}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ))}
      </>}
    </div>
  );
}
