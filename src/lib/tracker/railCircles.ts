import type { MembershipWithCircle } from '@/lib/services/membership';

export type RailCircle = {
  id: string;
  name: string;
  pending: boolean;
  teaching: boolean;
  /** 0013: the synthetic "Covering" entry — not a real circle, self-expiring. */
  covering?: boolean;
  /** The synthetic "All students" entry of a teacher with several circles. */
  overview?: boolean;
};

/** Rail id of the synthetic covering entry (route: /tracker/covering). */
export const COVERING_RAIL_ID = 'covering';
/** Rail id of the synthetic overview entry (route: /tracker/overview). */
export const OVERVIEW_RAIL_ID = 'overview';

/** Build the circle-rail list (active circles first, then pending invites) from memberships. */
export function railCircles(memberships: MembershipWithCircle[]): RailCircle[] {
  const active = memberships.filter((m) => m.status === 'active');
  const pending = memberships.filter((m) => m.status === 'pending');
  return [...active, ...pending].map((m) => ({
    id: m.circle_id,
    name: m.circle.name,
    pending: m.status === 'pending',
    teaching: m.role === 'teacher',
  }));
}
