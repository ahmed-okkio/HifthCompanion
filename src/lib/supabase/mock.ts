// Untyped in-memory row: the mock serves every table through one query builder.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous rows across ~20 tables; mirrors untyped PostgREST results
type Row = Record<string, any>;
const IS_SERVER = typeof window === 'undefined';

interface MockSet {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  is_default?: boolean;
}

interface MockAnnotation {
  id: string;
  set_id: string;
  page_number: number;
  canvas_json: unknown;
  updated_at: string;
  mark_count?: number;
  mark_colors?: Record<string, number> | null;
}

interface MockNote {
  id: string;
  set_id: string;
  page_number: number;
  body: string;
  x: number | null;
  y: number | null;
  created_at: string;
  updated_at: string;
}

export const MOCK_USER_ID = '52345ff6-3348-40d5-b6d8-1234567890ab';

// Global server-side DB
const globalForDb = global as unknown as {
  mockSets?: MockSet[];
  mockAnnotations?: MockAnnotation[];
  mockNotes?: MockNote[];
  mockCircle?: Row[];
  mockMembership?: Row[];
  mockProgressLog?: Row[];
  mockSession?: Row[];
  mockHomework?: Row[];
  mockMembershipNote?: Row[];
  mockAgendaItem?: Row[];
  mockExam?: Row[];
  mockProfiles?: Row[];
  mockWird?: Row[];
  mockWirdEntry?: Row[];
  mockUserHifth?: Row[];
  mockSetCollaborators?: Row[];
  mockCovering?: Row[];
  mockMushafBookmark?: Row[];
};

if (!globalForDb.mockSets) {
  globalForDb.mockSets = [];
}
if (!globalForDb.mockAnnotations) {
  globalForDb.mockAnnotations = [];
}
if (!globalForDb.mockNotes) {
  globalForDb.mockNotes = [];
}
if (!globalForDb.mockCircle) globalForDb.mockCircle = [];
if (!globalForDb.mockMembership) globalForDb.mockMembership = [];
if (!globalForDb.mockProgressLog) globalForDb.mockProgressLog = [];
if (!globalForDb.mockSession) globalForDb.mockSession = [];
if (!globalForDb.mockHomework) globalForDb.mockHomework = [];
if (!globalForDb.mockMembershipNote) globalForDb.mockMembershipNote = [];
if (!globalForDb.mockAgendaItem) globalForDb.mockAgendaItem = [];
if (!globalForDb.mockExam) globalForDb.mockExam = [];
if (!globalForDb.mockWird) globalForDb.mockWird = [];
if (!globalForDb.mockWirdEntry) globalForDb.mockWirdEntry = [];
if (!globalForDb.mockUserHifth) globalForDb.mockUserHifth = [];
if (!globalForDb.mockSetCollaborators) globalForDb.mockSetCollaborators = [];
if (!globalForDb.mockCovering) globalForDb.mockCovering = [];
if (!globalForDb.mockMushafBookmark) globalForDb.mockMushafBookmark = [];
// One seeded profile for the mock user; email_prefs '{}' ⇒ all events enabled.
if (!globalForDb.mockProfiles) globalForDb.mockProfiles = [
  // wird_reminder_time mirrors the 20260925000001 column default.
  { id: MOCK_USER_ID, first_name: 'Mock', last_name: 'User', email_prefs: {}, wird_reminder_time: '18:00:00' },
];

// Seeded config defaults mirroring the circle migration.
const SEED_STUDENT_STATUSES = [
  { label: 'Done', polarity: 'positive' },
  { label: 'Partial', polarity: 'neutral' },
  { label: 'Struggled', polarity: 'negative' },
];
const SEED_TEACHER_STATUSES = [
  { label: 'Excellent', polarity: 'positive' },
  { label: 'Good', polarity: 'positive' },
  { label: 'Needs work', polarity: 'negative' },
];

// Generic localStorage/global accessors for the tracker tables.
const TRACKER_STORAGE: Record<string, string> = {
  circle: 'mock_supabase_circle',
  membership: 'mock_supabase_membership',
  progress_log: 'mock_supabase_progress_log',
  session: 'mock_supabase_session',
  homework: 'mock_supabase_homework',
  membership_note: 'mock_supabase_membership_note',
  agenda_item: 'mock_supabase_agenda_item',
  exam: 'mock_supabase_exam',
  profiles: 'mock_supabase_profiles',
  wird: 'mock_supabase_wird',
  wird_entry: 'mock_supabase_wird_entry',
  user_hifth: 'mock_supabase_user_hifth',
  set_collaborators: 'mock_supabase_set_collaborators',
  covering: 'mock_supabase_covering',
  mushaf_bookmark: 'mock_supabase_mushaf_bookmark',
};
const TRACKER_GLOBAL: Record<string, 'mockCircle' | 'mockMembership' | 'mockProgressLog' | 'mockSession' | 'mockHomework' | 'mockMembershipNote' | 'mockAgendaItem' | 'mockExam' | 'mockProfiles' | 'mockWird' | 'mockWirdEntry' | 'mockUserHifth' | 'mockSetCollaborators' | 'mockCovering' | 'mockMushafBookmark'> = {
  circle: 'mockCircle',
  membership: 'mockMembership',
  progress_log: 'mockProgressLog',
  session: 'mockSession',
  homework: 'mockHomework',
  membership_note: 'mockMembershipNote',
  agenda_item: 'mockAgendaItem',
  exam: 'mockExam',
  profiles: 'mockProfiles',
  wird: 'mockWird',
  wird_entry: 'mockWirdEntry',
  user_hifth: 'mockUserHifth',
  set_collaborators: 'mockSetCollaborators',
  // Mock-only: rows the covering_sessions() RPC returns ({substitute_user_id, default_set_id, ...}).
  covering: 'mockCovering',
  mushaf_bookmark: 'mockMushafBookmark',
};
function trackerGet(table: string): Row[] {
  if (IS_SERVER) return (globalForDb as unknown as Record<string, Row[]>)[TRACKER_GLOBAL[table]]!;
  try { const v = localStorage.getItem(TRACKER_STORAGE[table]); return v ? JSON.parse(v) : []; } catch { return []; }
}
function trackerSave(table: string, rows: Row[]) {
  if (IS_SERVER) (globalForDb as unknown as Record<string, Row[]>)[TRACKER_GLOBAL[table]] = rows;
  else { try { localStorage.setItem(TRACKER_STORAGE[table], JSON.stringify(rows)); } catch {} }
}
function rid() { return Math.random().toString(36).substring(2, 11); }

// LocalStorage key helper
const STORAGE_KEY_SETS = 'mock_supabase_sets';
const STORAGE_KEY_ANNOTATIONS = 'mock_supabase_annotations';
const STORAGE_KEY_NOTES = 'mock_supabase_notes';

function getNotes(): MockNote[] {
  if (IS_SERVER) return globalForDb.mockNotes!;
  try {
    const val = localStorage.getItem(STORAGE_KEY_NOTES);
    return val ? JSON.parse(val) : [];
  } catch { return []; }
}

function saveNotes(notes: MockNote[]) {
  if (IS_SERVER) { globalForDb.mockNotes = notes; }
  else { try { localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(notes)); } catch {} }
}

function getSets(): MockSet[] {
  if (IS_SERVER) {
    return globalForDb.mockSets!;
  }
  try {
    const val = localStorage.getItem(STORAGE_KEY_SETS);
    return val ? JSON.parse(val) : [];
  } catch {
    return [];
  }
}

function saveSets(sets: MockSet[]) {
  if (IS_SERVER) {
    globalForDb.mockSets = sets;
  } else {
    try {
      localStorage.setItem(STORAGE_KEY_SETS, JSON.stringify(sets));
    } catch {}
  }
}

function getAnnotations(): MockAnnotation[] {
  if (IS_SERVER) {
    return globalForDb.mockAnnotations!;
  }
  try {
    const val = localStorage.getItem(STORAGE_KEY_ANNOTATIONS);
    return val ? JSON.parse(val) : [];
  } catch {
    return [];
  }
}

function saveAnnotations(annos: MockAnnotation[]) {
  if (IS_SERVER) {
    globalForDb.mockAnnotations = annos;
  } else {
    try {
      localStorage.setItem(STORAGE_KEY_ANNOTATIONS, JSON.stringify(annos));
    } catch {}
  }
}

class MockQueryBuilder {
  private table: string;
  private userId: string;
  private filters: { field: string; value: unknown }[] = [];
  private inFilters: { field: string; values: Row[] }[] = [];
  private isFilters: { field: string; value: unknown; negate?: boolean }[] = [];
  private orFilters: string[] = [];
  private selectColumns = '';
  private orderField: string | null = null;
  private orderAscending = true;
  private isSingle = false;
  private isMaybeSingle = false;

  private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private opValues: Row | null = null;
  private conflictKeys = ['membership_id', 'scheduled_at'];

  constructor(table: string, userId: string = MOCK_USER_ID) {
    this.table = table;
    this.userId = userId;
  }

  select(columns?: string) {
    // select is default op
    this.selectColumns = columns ?? '';
    return this;
  }

  eq(field: string, value: unknown) {
    this.filters.push({ field, value });
    return this;
  }

  match(query: Record<string, unknown>) {
    for (const [field, value] of Object.entries(query)) this.eq(field, value);
    return this;
  }

  in(field: string, values: Row[]) {
    this.inFilters.push({ field, values });
    return this;
  }

  // `.is(field, null)` — the soft-delete filter listWirds/getStudentWirdSummary
  // use. Matches strictly (null-aware), unlike eq's loose `==`.
  is(field: string, value: unknown) {
    this.isFilters.push({ field, value });
    return this;
  }

  // ponytail: only `.not(field, 'is', value)` — the one operator notes.ts uses.
  not(field: string, _op: 'is', value: unknown) {
    this.isFilters.push({ field, value, negate: true });
    return this;
  }

  lt(field: string, value: unknown) { this.orFilters.push(`${field}.lt.${value}`); return this; }
  gte(field: string, value: unknown) { this.orFilters.push(`${field}.gte.${value}`); return this; }

  // PostgREST `.or('a.is.null,b.gte.X')`. ponytail: only is/eq/gt/gte/lt/lte — what agenda.ts uses.
  or(expr: string) {
    this.orFilters.push(expr);
    return this;
  }

  order(field: string, options?: { ascending?: boolean }) {
    this.orderField = field;
    this.orderAscending = options?.ascending ?? true;
    return this;
  }

  single() {
    this.isSingle = true;
    return this;
  }

  maybeSingle() {
    this.isMaybeSingle = true;
    return this;
  }

  insert(values: Row | Row[]) {
    this.op = 'insert';
    this.opValues = values;
    return this;
  }

  update(values: Row | Row[]) {
    this.op = 'update';
    this.opValues = values;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  upsert(values: Row | Row[], options?: { onConflict?: string }) {
    this.op = 'upsert';
    this.opValues = values;
    if (options?.onConflict) this.conflictKeys = options.onConflict.split(',');
    return this;
  }

  private applyFilters<T extends Row>(items: T[]): T[] {
    let result = [...items];
    for (const filter of this.filters) {
      // `.eq('wird.user_id', x)` filters on an embedded `wird!inner(...)` row: join via `wird_id`.
      const [rel, col] = filter.field.split('.');
      result = col
        ? result.filter(item => trackerGet(rel).find((r: Row) => r.id === item[`${rel}_id`])?.[col] == filter.value)
        : result.filter(item => item[filter.field] == filter.value);
    }
    for (const f of this.inFilters) {
      result = result.filter(item => f.values.includes(item[f.field]));
    }
    for (const f of this.isFilters) {
      // `.is(field, null)` matches null/undefined; otherwise strict-equals.
      result = result.filter(item =>
        (f.value === null ? item[f.field] == null : item[f.field] === f.value) !== !!f.negate,
      );
    }
    for (const expr of this.orFilters) {
      const conds = expr.split(',').map((part) => {
        const [field, op, ...rest] = part.split('.');
        return { field, op, value: rest.join('.') };
      });
      result = result.filter(item => conds.some(({ field, op, value }) => {
        const v = item[field];
        if (op === 'is') return value === 'null' ? v == null : String(v) === value;
        if (op === 'eq') return String(v) === value;
        if (v == null) return false;
        if (op === 'gt') return v > value;
        if (op === 'gte') return v >= value;
        if (op === 'lt') return v < value;
        if (op === 'lte') return v <= value;
        return false;
      }));
    }
    return result;
  }

  async execute() {
    // PRD 0016 dec. 17: in the browser, tracker tables (wird, circle, ...) live in the
    // SERVER store that Playwright seeds; forward the query so client reads see fixtures.
    // annotation_sets too (PRD 0016 M4): server actions write them, /sets reads them here.
    // ponytail: annotations/notes stay in localStorage (their client paths own them).
    if (!IS_SERVER && (this.table in TRACKER_GLOBAL || this.table === 'annotation_sets')) {
      const res = await fetch('/api/test/tracker', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: this }),
      });
      const body = await res.json();
      if (body.error) throw body.error;
      return body.data;
    }
    if (this.table === 'annotation_sets') {
      if (this.op === 'insert') {
        const sets = getSets();
        const newSet = {
          id: Math.random().toString(36).substring(2, 9),
          user_id: this.userId,
          name: this.opValues?.name ?? '',
          created_at: new Date().toISOString(),
          ...this.opValues,
        };
        sets.push(newSet);
        saveSets(sets);
        return newSet;
      }
      
      if (this.op === 'update') {
        const sets = getSets();
        const filtered = this.applyFilters(sets);
        for (const item of filtered) {
          Object.assign(item, this.opValues);
        }
        saveSets(sets);
        return filtered;
      }

      if (this.op === 'delete') {
        const sets = getSets();
        const filtered = this.applyFilters(sets);
        const idsToDelete = new Set(filtered.map(item => item.id));
        const remaining = sets.filter(item => !idsToDelete.has(item.id));
        saveSets(remaining);
        return filtered;
      }

      // Default: select
      let sets = getSets();
      sets = this.applyFilters(sets);
      // RLS mirror (0016 M7): a set is visible to its owner, a collaborator, a covering substitute, or the student's teacher (default set).
      const uid = this.userId;
      sets = sets.filter((s) =>
        s.user_id === uid ||
        trackerGet('set_collaborators').some((c) => c.set_id === s.id && c.user_id === uid) ||
        trackerGet('covering').some((c) => c.default_set_id === s.id && c.substitute_user_id === uid) ||
        // teacher_reads_default_set: the teacher of an active student's circle reads that student's default set.
        (s.is_default && trackerGet('membership').some((m) => m.user_id === s.user_id && m.role === 'student' && m.status === 'active' &&
          trackerGet('circle').some((c) => c.id === m.circle_id && c.teacher_id === uid))));
      if (this.orderField) {
        sets.sort((a: Row, b: Row) => {
          const valA = a[this.orderField!];
          const valB = b[this.orderField!];
          if (valA < valB) return this.orderAscending ? -1 : 1;
          if (valA > valB) return this.orderAscending ? 1 : -1;
          return 0;
        });
      }
      if (this.isSingle || this.isMaybeSingle) {
        return sets[0] ?? null;
      }
      return sets;
    } else if (this.table === 'annotations') {
      if (this.op === 'upsert') {
        const annos = getAnnotations();
        const setId = this.opValues!.set_id;
        const pageNum = this.opValues!.page_number;
        const existingIdx = annos.findIndex(a => a.set_id === setId && a.page_number === pageNum);
        let updatedOrCreated: MockAnnotation;
        if (existingIdx > -1) {
          annos[existingIdx] = {
            ...annos[existingIdx],
            ...this.opValues,
            updated_at: new Date().toISOString(),
          };
          updatedOrCreated = annos[existingIdx];
        } else {
          updatedOrCreated = {
            id: Math.random().toString(36).substring(2, 9),
            ...this.opValues,
            updated_at: new Date().toISOString(),
          } as MockAnnotation;
          annos.push(updatedOrCreated);
        }
        saveAnnotations(annos);
        return updatedOrCreated;
      }

      if (this.op === 'delete') {
        const annos = getAnnotations();
        const gone = new Set(this.applyFilters(annos));
        saveAnnotations(annos.filter((a) => !gone.has(a)));
        return null;
      }

      // Default: select
      let annos = getAnnotations();
      annos = this.applyFilters(annos);
      if (this.isSingle || this.isMaybeSingle) {
        return annos[0] ?? null;
      }
      return annos;
    } else if (this.table === 'notes') {
      if (this.op === 'insert') {
        const notes = getNotes();
        const newNote: MockNote = {
          id: Math.random().toString(36).substring(2, 9),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...this.opValues,
        } as MockNote;
        notes.push(newNote);
        saveNotes(notes);
        return newNote;
      }
      if (this.op === 'update') {
        const notes = getNotes();
        const filtered = this.applyFilters(notes);
        for (const n of filtered) Object.assign(n, this.opValues);
        saveNotes(notes);
        return filtered[0] ?? null;
      }
      if (this.op === 'delete') {
        const notes = getNotes();
        const filtered = this.applyFilters(notes);
        const ids = new Set(filtered.map((n: Row) => n.id));
        saveNotes(notes.filter((n: Row) => !ids.has(n.id)));
        return null;
      }
      // select
      let notes = getNotes();
      notes = this.applyFilters(notes) as MockNote[];
      if (this.orderField) {
        notes.sort((a: Row, b: Row) => {
          if (a[this.orderField!] < b[this.orderField!]) return this.orderAscending ? -1 : 1;
          if (a[this.orderField!] > b[this.orderField!]) return this.orderAscending ? 1 : -1;
          return 0;
        });
      }
      if (this.isSingle) return notes[0] ?? null;
      return notes;
    } else if (this.table in TRACKER_GLOBAL) {
      return this.executeTracker();
    }
    return [];
  }

  private sortRows(rows: Row[]) {
    if (!this.orderField) return rows;
    return rows.sort((a: Row, b: Row) => {
      if (a[this.orderField!] < b[this.orderField!]) return this.orderAscending ? -1 : 1;
      if (a[this.orderField!] > b[this.orderField!]) return this.orderAscending ? 1 : -1;
      return 0;
    });
  }

  private executeTracker() {
    const table = this.table;
    const rows = trackerGet(table);

    if (this.op === 'insert' || this.op === 'upsert') {
      const now = new Date().toISOString();
      // upsert: replace existing row matching the conflict keys, else insert.
      const rowsToWrite = Array.isArray(this.opValues) ? this.opValues : [this.opValues];
      if (this.op === 'upsert') {
        const written: Row[] = [];
        for (const v of rowsToWrite) {
          const idx = rows.findIndex(
            (r: Row) => this.conflictKeys.every(k => r[k] === v[k]),
          );
          if (idx >= 0) {
            Object.assign(rows[idx], v);
            written.push(rows[idx]);
          } else {
            const r = { id: rid(), is_adhoc: false, canceled: false, attendance_status: null, created_at: now, ...v };
            rows.push(r);
            written.push(r);
          }
        }
        trackerSave(table, rows);
        return written.length === 1 ? written[0] : written;
      }
      if (Array.isArray(this.opValues)) {
        const inserted = rowsToWrite.map((v: Row) => {
          const defaults = table === 'homework' ? { prescribed_by: this.userId, deadline: null }
            : table === 'progress_log' ? { homework_id: null, log_date: now.slice(0, 10), updated_at: now, reviewed_at: null } : {};
          const r = { id: rid(), created_at: now, ...defaults, ...v };
          rows.push(r);
          return r;
        });
        trackerSave(table, rows);
        return inserted;
      }
      let row: Row = { id: rid(), ...this.opValues };
      if (table === 'circle') {
        row = {
          invite_code: rid().slice(0, 12),
          teacher_id: this.userId,
          student_statuses: SEED_STUDENT_STATUSES,
          teacher_statuses: SEED_TEACHER_STATUSES,
          created_at: now,
          ...row,
        };
      } else if (table === 'membership') {
        row = {
          user_id: this.userId,
          role: 'student',
          status: 'active',
          schedule: null,
          joined_at: now,
          ...row,
        };
      } else if (table === 'session') {
        row = { is_adhoc: false, canceled: false, attendance_status: null, created_at: now, ...row };
      } else if (table === 'homework') {
        row = { prescribed_by: this.userId, deadline: null, created_at: now, ...row };
      } else if (table === 'membership_note') {
        row = { author_id: this.userId, created_at: now, ...row };
      } else if (table === 'agenda_item') {
        row = { author_id: this.userId, done_at: null, created_at: now, updated_at: now, ...row };
      } else if (table === 'wird') {
        // Mirrors the column defaults in 20260921000001_wird.sql.
        row = {
          user_id: this.userId, scope_source: 'pages', surahs: null, cycle_seq: 1,
          created_at: now, updated_at: now, deleted_at: null, ...row,
        };
      } else if (table === 'wird_entry') {
        row = { created_at: now, ...row };
      } else {
        // progress_log
        row = { homework_id: null, log_date: now.slice(0, 10), created_at: now, updated_at: now, reviewed_at: null, ...row };
      }
      rows.push(row);
      trackerSave(table, rows);
      return row;
    }

    if (this.op === 'update') {
      const filtered = this.applyFilters(rows);
      for (const r of filtered) Object.assign(r, this.opValues);
      trackerSave(table, rows);
      return filtered[0] ?? null;
    }

    if (this.op === 'delete') {
      const filtered = this.applyFilters(rows);
      const ids = new Set(filtered.map((r: Row) => r.id));
      trackerSave(table, rows.filter((r: Row) => !ids.has(r.id)));
      // Mirrors membership.circle_id's `on delete cascade`.
      if (table === 'circle') trackerSave('membership', trackerGet('membership').filter((m) => !ids.has(m.circle_id)));
      return null;
    }

    // select
    let result = this.sortRows(this.applyFilters(rows));
    // Embed: membership.select('*, circle:circle_id(*)') is the "my memberships"
    // landing query — RLS scopes it to the current user. Mirror that here when no
    // explicit circle_id filter is present (teacher roster reads keep that filter).
    if (
      table === 'membership' &&
      this.selectColumns.includes('circle') &&
      !this.filters.some((f) => f.field === 'circle_id')
    ) {
      result = result.filter((m: Row) => m.user_id === this.userId);
    }
    if (table === 'membership' && this.selectColumns.includes('circle')) {
      const circles = trackerGet('circle');
      result = result.map((m: Row) => ({
        ...m,
        circle: circles.find((h: Row) => h.id === m.circle_id) ?? null,
      }));
    }
    // Overdue counts embed each homework's logs.
    if (table === 'homework' && this.selectColumns.includes('progress_log(')) {
      const logs = trackerGet('progress_log');
      result = result.map((h: Row) => ({ ...h, progress_log: logs.filter((l: Row) => l.homework_id === h.id) }));
    }
    if (this.isSingle || this.isMaybeSingle) return result[0] ?? null;
    return result;
  }

  then(onfulfilled: (value: unknown) => unknown, onrejected?: (reason: unknown) => unknown) {
    this.execute()
      .then(data => onfulfilled({ data, error: null }))
      .catch(err => {
        if (onrejected) onrejected(err);
        else onfulfilled({ data: null, error: err });
      });
  }
}

export class MockSupabaseClient {
  private authenticated = false;
  private userId: string;

  constructor(authenticated: boolean, userId: string = MOCK_USER_ID) {
    this.authenticated = authenticated;
    this.userId = userId;
  }

  auth = {
    getUser: async () => {
      if (!this.authenticated) {
        return { data: { user: null }, error: null };
      }
      return {
        data: {
          user: { id: this.userId, email: emailForUser(this.userId) },
        },
        error: null,
      };
    },
    getSession: async () => {
      if (!this.authenticated) {
        return { data: { session: null }, error: null };
      }
      return {
        data: {
          session: { user: { id: this.userId, email: emailForUser(this.userId) } },
        },
        error: null,
      };
    },
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
    updateUser: async () => this.authenticated
      ? { data: { user: { id: this.userId } }, error: null }
      : { data: { user: null }, error: { message: 'Auth session missing!' } },
    // Logout (E6): drop the identity cookie, as the real client drops its session.
    signOut: async () => {
      if (typeof document !== 'undefined') document.cookie = 'sb-auth-token=; Max-Age=0; path=/';
      this.authenticated = false;
      return { error: null };
    },
  };

  from(table: string) {
    return new MockQueryBuilder(table, this.userId);
  }

  async rpc(fn: string, args?: Row) {
    if (fn === 'covering_sessions') {
      return await this.from('covering').select('*').eq('substitute_user_id', this.userId);
    }
    if (fn === 'marked_pages') {
      const data = getAnnotations().filter((a) => a.set_id === args?.p_set_id).map((a) => ({ page: a.page_number, count: a.mark_count ?? 0, colors: a.mark_colors }));
      return { data, error: null };
    }
    if (fn === 'circle_roster') {
      const { data: members } = await this.from('membership').select('*').eq('circle_id', args?._circle) as unknown as { data: Row[] };
      const { data: profiles } = await this.from('profiles').select('*') as unknown as { data: Row[] };
      const data = members.filter((m) => m.status === 'active').map((m) => {
        const p = profiles.find((x) => x.id === m.user_id);
        return { user_id: m.user_id, role: m.role, first_name: p?.first_name ?? null, last_name: p?.last_name ?? null };
      });
      return { data, error: null };
    }
    if (fn === 'user_id_by_email') {
      // Mock: resolve any known e2e identity by email (teacher/student fixtures).
      const email = (args?._email ?? '').toLowerCase();
      return { data: userIdForEmail(email), error: null };
    }
    if (fn === 'account_by_email') {
      const email = (args?._email ?? '').toLowerCase();
      const id = userIdForEmail(email);
      return { data: id ? [{ id, first_name: null, last_name: null }] : [], error: null };
    }
    if (fn === 'accounts_by_email_prefix') {
      const prefix = (args?._prefix ?? '').toLowerCase();
      const data = prefix.length >= 3
        ? Object.entries(E2E_USERS)
            .filter(([email]) => email.startsWith(prefix))
            .slice(0, 5)
            .map(([email, id]) => ({ id, email, first_name: null, last_name: null }))
        : [];
      return { data, error: null };
    }
    return { data: null, error: null };
  }
}

// Server side of the forwarded browser query above (test route only).
export function __runMockQuery(state: Row) {
  return Object.assign(new MockQueryBuilder(state.table, state.userId), state).execute();
}

// --- E2E multi-user fixtures -------------------------------------------------
// Deterministic teacher/student identities so a two-actor flow can be exercised.
// Test-only: reached only when the mock client is active (E2E env gate upstream).
export const E2E_USERS: Record<string, string> = {
  'teacher@example.com': MOCK_USER_ID,
  'student@example.com': '6a1b2c3d-4e5f-6789-abcd-0123456789ef',
  'test@example.com': MOCK_USER_ID,
};
function userIdForEmail(email: string): string | null {
  return E2E_USERS[email.toLowerCase()] ?? null;
}
function emailForUser(userId: string): string {
  for (const [email, id] of Object.entries(E2E_USERS)) {
    if (id === userId) return email;
  }
  return 'test@example.com';
}

// --- Test-only server-store seed/reset --------------------------------------
// The server reads tracker tables from a process global. Playwright runs in the
// browser and cannot touch that global, so a test-only route handler POSTs here
// to seed/reset deterministic fixtures. Guarded upstream by the E2E env gate.
// `tables` limits the wipe to those tables — specs run in parallel against one server
// store, so a full reset from one spec deletes another spec's rows mid-test.
export function __resetMockStore(tables?: string[], userId?: string) {
  // Per-user wipe: only that identity's rows (user_id), so parallel tests never touch each other.
  if (tables && userId) {
    const g = globalForDb as unknown as Record<string, Row[]>;
    for (const t of tables) g[TRACKER_GLOBAL[t]] = g[TRACKER_GLOBAL[t]].filter((r) => r.user_id !== userId);
    return;
  }
  if (tables) {
    for (const t of tables) (globalForDb as unknown as Record<string, Row[]>)[TRACKER_GLOBAL[t]] = [];
    return;
  }
  globalForDb.mockSets = [];
  globalForDb.mockAnnotations = [];
  globalForDb.mockNotes = [];
  globalForDb.mockCircle = [];
  globalForDb.mockMembership = [];
  globalForDb.mockProgressLog = [];
  globalForDb.mockSession = [];
  globalForDb.mockHomework = [];
  globalForDb.mockMembershipNote = [];
  globalForDb.mockAgendaItem = [];
  globalForDb.mockExam = [];
  globalForDb.mockWird = [];
  globalForDb.mockWirdEntry = [];
  globalForDb.mockUserHifth = [];
  globalForDb.mockSetCollaborators = [];
  globalForDb.mockCovering = [];
  globalForDb.mockMushafBookmark = [];
}

export function __seedMockStore(payload: Partial<{
  circle: Row[];
  membership: Row[];
  progress_log: Row[];
  session: Row[];
  homework: Row[];
  membership_note: Row[];
  agenda_item: Row[];
  exam: Row[];
  wird: Row[];
  wird_entry: Row[];
  user_hifth: Row[];
  annotation_sets: MockSet[];
  set_collaborators: Row[];
  covering: Row[];
  profiles: Row[];
}>) {
  if (payload.circle) globalForDb.mockCircle!.push(...payload.circle);
  if (payload.membership) globalForDb.mockMembership!.push(...payload.membership);
  if (payload.progress_log) globalForDb.mockProgressLog!.push(...payload.progress_log);
  if (payload.session) globalForDb.mockSession!.push(...payload.session);
  if (payload.homework) globalForDb.mockHomework!.push(...payload.homework);
  if (payload.membership_note) globalForDb.mockMembershipNote!.push(...payload.membership_note);
  if (payload.agenda_item) globalForDb.mockAgendaItem!.push(...payload.agenda_item);
  if (payload.exam) globalForDb.mockExam!.push(...payload.exam);
  if (payload.wird) globalForDb.mockWird!.push(...payload.wird);
  if (payload.wird_entry) globalForDb.mockWirdEntry!.push(...payload.wird_entry);
  if (payload.user_hifth) globalForDb.mockUserHifth!.push(...payload.user_hifth);
  if (payload.annotation_sets) globalForDb.mockSets!.push(...payload.annotation_sets);
  if (payload.set_collaborators) globalForDb.mockSetCollaborators!.push(...payload.set_collaborators);
  if (payload.covering) globalForDb.mockCovering!.push(...payload.covering);
  if (payload.profiles) globalForDb.mockProfiles!.push(...payload.profiles);
}
