import { createClient } from '@/lib/supabase/client';
import { TOTAL_PAGES } from '@/lib/quran';

// One bookmark per mushaf. localStorage is what every screen shows (instant, works offline and
// for guests); a signed-in user's copy is written through to `mushaf_bookmark` and synced back.
const OWN_KEY = 'pinnedSurahPage';
const SHARE_PREFIX = `${OWN_KEY}:/share/`;
/** User id the local copy was last synced for; absent = guest bookmarks, uploaded at first sync. */
const OWNER_KEY = 'hifth:bookmarkOwner';
const TABLE = 'mushaf_bookmark';

export type BookmarkNotice =
  | { kind: 'set' | 'removed'; page: number; undo: () => void }
  | { kind: 'offline' | 'failed' };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
let notice: BookmarkNotice | null = null;

export function subscribeBookmarks(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener); // another tab
  return () => { listeners.delete(listener); window.removeEventListener('storage', listener); };
}
export const getNotice = () => notice;
export function setNotice(next: BookmarkNotice | null) { notice = next; emit(); }

/** 'own' for the reader, the set id for a shared mushaf. */
const mushafOf = (basePath?: string) => basePath?.startsWith('/share/') ? basePath.slice('/share/'.length) : 'own';
const keyOf = (mushaf: string) => mushaf === 'own' ? OWN_KEY : SHARE_PREFIX + mushaf;

const readKey = (key: string): number | null => {
  const n = parseInt(localStorage.getItem(key) ?? '', 10);
  return n >= 1 && n <= TOTAL_PAGES ? n : null;
};
const writeKey = (key: string, page: number | null) => {
  if (page === null) localStorage.removeItem(key);
  else localStorage.setItem(key, String(page));
};
const localKeys = () => Object.keys(localStorage).filter(k => k === OWN_KEY || k.startsWith(SHARE_PREFIX));

export const readBookmark = (basePath?: string) => readKey(keyOf(mushafOf(basePath)));

// A sync that started before a local change must not overwrite it.
let version = 0;
let pending = 0;
let queue: Promise<void> = Promise.resolve();
const lastWrite: Record<string, symbol> = {};

/** Apply at once, then save to the account; a failed save rolls back with a visible error. */
export function setBookmark(basePath: string | undefined, page: number | null, quiet = false): Promise<void> {
  const mushaf = mushafOf(basePath);
  const key = keyOf(mushaf);
  const prev = readKey(key);
  const mine = lastWrite[key] = Symbol();
  version++;
  pending++;
  writeKey(key, page);
  const shown = page ?? prev;
  setNotice(quiet || shown === null ? null : {
    kind: page === null ? 'removed' : 'set',
    page: shown,
    undo: () => { void setBookmark(basePath, prev, true); },
  });

  // One at a time, so a quick set + undo can't reach the server out of order.
  queue = queue.then(async () => {
    try {
      if (localStorage.getItem(OWNER_KEY) && !navigator.onLine) throw new Error('offline');
      const sb = createClient();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return;
      const user_id = session.user.id;
      const { error } = page === null
        ? await sb.from(TABLE).delete().eq('user_id', user_id).eq('mushaf', mushaf)
        : await sb.from(TABLE).upsert({ user_id, mushaf, page }, { onConflict: 'user_id,mushaf' });
      if (error) throw error;
    } catch {
      if (lastWrite[key] !== mine) return; // a newer change decides
      writeKey(key, prev);
      setNotice({ kind: navigator.onLine ? 'failed' : 'offline' });
    } finally {
      pending--;
    }
    // This change cancelled the first sync. Finish it, or the next load would take these for
    // guest bookmarks and re-upload ones removed on another device.
    if (!pending && !localStorage.getItem(OWNER_KEY)) await syncBookmarks().catch(() => {});
  });
  return queue;
}

/** Bring the account's bookmarks into this browser. The account wins; guest ones it lacks are uploaded. */
export async function syncBookmarks(): Promise<void> {
  if (pending) return;
  const started = version;
  const sb = createClient();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const user_id = session.user.id;
  const { data, error } = await sb.from(TABLE).select('mushaf, page').eq('user_id', user_id);
  if (error) throw error;
  const pages = new Map<string, number>((data ?? []).map((r: { mushaf: string; page: number }) => [r.mushaf, r.page]));

  if (version !== started) return;
  if (!localStorage.getItem(OWNER_KEY)) {
    const guest = localKeys()
      .map(key => ({ user_id, mushaf: key === OWN_KEY ? 'own' : key.slice(SHARE_PREFIX.length), page: readKey(key) }))
      .filter((r): r is typeof r & { page: number } => r.page !== null && !pages.has(r.mushaf));
    if (guest.length) {
      const { error: upErr } = await sb.from(TABLE).upsert(guest, { onConflict: 'user_id,mushaf', ignoreDuplicates: true });
      if (upErr) throw upErr;
      guest.forEach(r => pages.set(r.mushaf, r.page));
    }
    if (version !== started) return;
  }
  localKeys().forEach(key => localStorage.removeItem(key));
  pages.forEach((page, mushaf) => writeKey(keyOf(mushaf), page));
  localStorage.setItem(OWNER_KEY, user_id);
  emit();
}

/** Logout: the next person on this browser must not see or inherit these. */
export function clearLocalBookmarks() {
  version++;
  [...localKeys(), OWNER_KEY].forEach(key => localStorage.removeItem(key));
  setNotice(null);
}

const START_WAIT_MS = 1500;
/** Page a mushaf opens on. Waits briefly for the account's copy so another device's bookmark is honoured. */
export async function startPage(basePath?: string): Promise<number> {
  if (navigator.onLine) {
    await Promise.race([syncBookmarks().catch(() => {}), new Promise(r => setTimeout(r, START_WAIT_MS))]);
  }
  return readBookmark(basePath) ?? 1;
}
