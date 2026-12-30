/**
 * Loyalty Stamps rules, shared by the till and the Loyalty Stamps page.
 *   - A completed bill with a customer gives one stamp. A bill that uses a reward gives none.
 *   - A reward opens when the card has enough stamps, and each one can be used once per card.
 *   - Using the highest reward takes its stamps off and starts a new card; any extra stamps carry over.
 */
import { DEFAULT_LOYALTY_REWARDS, type LoyaltyReward } from '@biz/shared';
import { and, asc, eq } from 'drizzle-orm';
import { isModuleEnabledForBranch } from '../../core/access';
import type { TenantUserContext } from '../../core/context';
import { schema, type Tx } from '../../core/db';
import { badRequest } from '../../core/errors';

const { loyaltyCards, loyaltyEntries, loyaltySettings, posSales } = schema;

export interface CardState { stamps: number; used: number[] }

/** Is the app on for the company (enabledModules covers plan and platform) and for this branch? */
export async function loyaltyOn(tx: Tx, a: TenantUserContext, branchId: string) {
  return a.enabledModules.has('loyalty') && (await isModuleEnabledForBranch(tx, a.tenantId, 'loyalty', branchId));
}

/** The company's rewards, fewest stamps first. */
export async function loyaltyRewards(tx: Tx, tenantId: string): Promise<LoyaltyReward[]> {
  const [s] = await tx.select().from(loyaltySettings).where(eq(loyaltySettings.tenantId, tenantId));
  return [...(s?.rewards ?? DEFAULT_LOYALTY_REWARDS)].sort((x, y) => x.stamps - y.stamps);
}

/** The card with each reward marked used, ready or not yet. */
export function describeCard(card: CardState | null | undefined, rewards: LoyaltyReward[]) {
  const stamps = card?.stamps ?? 0;
  const used = card?.used ?? [];
  return {
    stamps,
    size: rewards[rewards.length - 1].stamps,
    rewards: rewards.map((r) => ({ ...r, state: used.includes(r.stamps) ? ('used' as const) : stamps >= r.stamps ? ('ready' as const) : ('locked' as const) })),
  };
}

/** Locks the customer's card (making it on first use), so two tills cannot use one reward twice. */
export async function lockCard(tx: Tx, tenantId: string, customerId: string) {
  await tx.insert(loyaltyCards).values({ tenantId, customerId }).onConflictDoNothing();
  const [card] = await tx.select().from(loyaltyCards)
    .where(and(eq(loyaltyCards.tenantId, tenantId), eq(loyaltyCards.customerId, customerId))).for('update');
  return card;
}

/** The reward asked for at the till, if this card may use it now. */
export function pickReward(card: CardState, rewards: LoyaltyReward[], wanted: number): LoyaltyReward {
  const r = describeCard(card, rewards).rewards.find((x) => x.stamps === wanted);
  if (!r) throw badRequest('This loyalty reward has changed. Go back and open checkout again.');
  if (r.state === 'used') throw badRequest('This loyalty reward was already used on this card.');
  if (r.state === 'locked') throw badRequest(`The customer has ${card.stamps} stamps and needs ${r.stamps} for this reward.`);
  return { stamps: r.stamps, percent: r.percent };
}

/** Writes the result of a bill on the (locked) card: the reward used, or one stamp earned. */
export async function recordSale(tx: Tx, a: TenantUserContext, card: typeof loyaltyCards.$inferSelect, rewards: LoyaltyReward[], reward: LoyaltyReward | null, saleId: string) {
  const last = !!reward && reward.stamps === rewards[rewards.length - 1].stamps;
  const change = reward ? (last ? -reward.stamps : 0) : 1;
  const stamps = card.stamps + change;
  const used = last ? [] : reward ? [...card.used, reward.stamps] : card.used;
  await tx.update(loyaltyCards).set({ stamps, used, updatedAt: new Date() }).where(eq(loyaltyCards.id, card.id));
  await tx.insert(loyaltyEntries).values({
    tenantId: a.tenantId, customerId: card.customerId, saleId, type: reward ? 'reward' : 'earn', change, stampsAfter: stamps,
    rewardStamps: reward?.stamps ?? null, rewardPercent: reward ? reward.percent.toFixed(2) : null, createdBy: a.userId, createdByName: a.user.fullName,
  });
}

/**
 * Takes back what a canceled bill did to its customer's card: the stamp it earned comes off (never
 * below zero), or the reward it used can be used again. Bills without a stamp entry change nothing.
 */
export async function reverseSale(tx: Tx, a: TenantUserContext, saleId: string, invoice: string) {
  const [entry] = await tx.select().from(loyaltyEntries).where(and(eq(loyaltyEntries.tenantId, a.tenantId), eq(loyaltyEntries.saleId, saleId)));
  if (!entry) return;
  const card = await lockCard(tx, a.tenantId, entry.customerId);
  let used = card.used;
  if (entry.type === 'reward') {
    // Rewards used by bills that still stand; a highest reward (it takes stamps off) starts a new card.
    const rewards = await tx.select({ id: loyaltyEntries.id, stamps: loyaltyEntries.rewardStamps, change: loyaltyEntries.change, status: posSales.status })
      .from(loyaltyEntries).innerJoin(posSales, eq(posSales.id, loyaltyEntries.saleId))
      .where(and(eq(loyaltyEntries.tenantId, a.tenantId), eq(loyaltyEntries.customerId, entry.customerId), eq(loyaltyEntries.type, 'reward')))
      .orderBy(asc(loyaltyEntries.createdAt));
    used = [];
    for (const r of rewards) {
      if (r.id === entry.id || r.status !== 'completed') continue;
      if (r.change < 0) used = [];
      else if (!used.includes(r.stamps!)) used.push(r.stamps!);
    }
  }
  const stamps = Math.max(0, card.stamps - entry.change);
  await tx.update(loyaltyCards).set({ stamps, used, updatedAt: new Date() }).where(eq(loyaltyCards.id, card.id));
  await tx.insert(loyaltyEntries).values({
    tenantId: a.tenantId, customerId: entry.customerId, type: 'adjust', change: stamps - card.stamps, stampsAfter: stamps,
    reason: `${invoice} canceled`, createdBy: a.userId, createdByName: a.user.fullName,
  });
}
