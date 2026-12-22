// Query keys (PRD 0016). Mutations invalidate by prefix, e.g. qk.wird covers every wird screen.
export const qk = {
  me: ['me'] as const,
  // Under qk.me: a settings write invalidates qk.me and refreshes the menu name too.
  settings: ['me', 'settings'] as const,
  wird: ['wird'] as const,
  wirdDaily: ['wird', 'daily'] as const,
  wirdManage: ['wird', 'manage'] as const,
  // Under qk.wird: marking a portion read freshens the map.
  wirdProgress: ['wird', 'progress'] as const,
  bookmarks: ['bookmarks'] as const,
  sets: ['sets'] as const,
  notes: (setId: string, page: number) => ['notes', setId, page] as const,
  annotation: (setId: string, page: number) => ['annotation', setId, page] as const,
  share: (setId: string) => ['share', setId] as const,
  shared: ['shared'] as const,
  // Every tracker mutation invalidates qk.tracker (src/lib/tracker/actions.ts).
  tracker: ['tracker'] as const,
  trackerRail: ['tracker', 'rail'] as const,
  trackerCovering: ['tracker', 'covering'] as const,
  trackerOverview: ['tracker', 'overview'] as const,
  trackerCircle: (circleId: string) => ['tracker', 'circle', circleId] as const,
  trackerManage: (circleId: string, horizonDays: number) => ['tracker', 'manage', circleId, horizonDays] as const,
  trackerStudent: (circleId: string, membershipId: string) => ['tracker', 'student', circleId, membershipId] as const,
};
