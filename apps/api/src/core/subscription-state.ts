/** Effective subscription state, computed from dates so an expired trial is never treated as live. */
export interface SubscriptionLike {
  status: string;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date;
}

export function effectiveSubscriptionStatus(sub: SubscriptionLike | null | undefined, now = new Date()): string {
  if (!sub) return 'expired';
  if (sub.status === 'trial' && sub.trialEndsAt && sub.trialEndsAt < now) return 'expired';
  if (sub.status === 'active' && sub.currentPeriodEnd < now) return 'expired';
  return sub.status;
}

export const isSubscriptionUsable = (status: string) => status === 'trial' || status === 'active';
