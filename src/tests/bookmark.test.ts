import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory account behind a fake client: just the calls src/lib/bookmark.ts makes.
type BookmarkRow = { user_id: string; mushaf: string; page: number };
const h = vi.hoisted(() => ({ user: null as string | null, rows: [] as { user_id: string; mushaf: string; page: number }[], fail: false }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: h.user ? { user: { id: h.user } } : null } }) },
    from: () => ({
      select: () => ({ eq: async (_: string, u: string) => ({ data: h.rows.filter(r => r.user_id === u), error: null }) }),
      upsert: async (v: BookmarkRow | BookmarkRow[]) => {
        if (h.fail) return { error: { message: 'boom' } };
        for (const r of [v].flat()) h.rows = [...h.rows.filter(x => x.user_id !== r.user_id || x.mushaf !== r.mushaf), r];
        return { error: null };
      },
      delete: () => ({
        eq: (_: string, u: string) => ({
          eq: async (_k: string, m: string) => {
            h.rows = h.rows.filter(x => x.user_id !== u || x.mushaf !== m);
            return { error: null };
          },
        }),
      }),
    }),
  }),
}));
import { clearLocalBookmarks, getNotice, readBookmark, setBookmark, startPage, syncBookmarks } from '@/lib/bookmark';

describe('bookmark sync', () => {
  beforeEach(() => { clearLocalBookmarks(); h.user = 'a'; h.rows = []; h.fail = false; });

  it('keeps one bookmark per mushaf and opens on it', async () => {
    await setBookmark(undefined, 255);
    await setBookmark('/share/s1', 40);
    await setBookmark(undefined, 294);
    expect(h.rows).toEqual([{ user_id: 'a', mushaf: 's1', page: 40 }, { user_id: 'a', mushaf: 'own', page: 294 }]);
    expect(await startPage()).toBe(294);
    expect(await startPage('/share/s1')).toBe(40);
  });

  it('first sign-in: the account wins, and only bookmarks it lacks are uploaded', async () => {
    h.user = null;
    await setBookmark(undefined, 10);
    await setBookmark('/share/s1', 20);
    expect(h.rows).toEqual([]);
    h.user = 'a';
    h.rows = [{ user_id: 'a', mushaf: 'own', page: 300 }];
    await syncBookmarks();
    expect(readBookmark()).toBe(300);
    expect(h.rows).toContainEqual({ user_id: 'a', mushaf: 's1', page: 20 });
  });

  it('a removal on another device is not undone by this one', async () => {
    await setBookmark(undefined, 10);
    await syncBookmarks();
    h.rows = [];
    await syncBookmarks();
    expect(readBookmark()).toBeNull();
    expect(h.rows).toEqual([]);
  });

  it("another user on this browser does not inherit the last one's bookmark", async () => {
    await setBookmark(undefined, 10);
    await syncBookmarks();
    h.user = 'b';
    await syncBookmarks();
    expect(readBookmark()).toBeNull();
    expect(h.rows.filter(r => r.user_id === 'b')).toEqual([]);
  });

  it('a failed save rolls back and says so; undo restores the old page', async () => {
    await setBookmark(undefined, 10);
    h.fail = true;
    const saving = setBookmark(undefined, 20);
    expect(readBookmark()).toBe(20); // shown before the server answers
    await saving;
    expect(readBookmark()).toBe(10);
    expect(getNotice()?.kind).toBe('failed');

    h.fail = false;
    await setBookmark(undefined, 30);
    const n = getNotice();
    if (n?.kind !== 'set') throw new Error('expected an undo notice');
    n.undo();
    expect(readBookmark()).toBe(10);
    await setBookmark('/share/x', null); // drains the queue
    expect(h.rows).toEqual([{ user_id: 'a', mushaf: 'own', page: 10 }]);
  });

  it('a sync that started before a change does not overwrite it', async () => {
    h.rows = [{ user_id: 'a', mushaf: 'own', page: 5 }];
    const sync = syncBookmarks();
    const saving = setBookmark(undefined, 99);
    await Promise.all([sync, saving]);
    expect(readBookmark()).toBe(99);
  });

  it('a change made during the first sync does not bring back a later removal', async () => {
    const sync = syncBookmarks();
    await Promise.all([setBookmark(undefined, 99), sync]);
    h.rows = []; // removed on another device
    await syncBookmarks();
    expect(readBookmark()).toBeNull();
    expect(h.rows).toEqual([]);
  });
});
