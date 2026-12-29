import { resourcePermissions } from '../permissions';
import type { ModuleManifest } from './types';

/** Loyalty Stamps: a stamp per bill for each customer, and a discount once enough are collected. */
export const LOYALTY = {
  view: 'loyalty.module.view',
  manage: 'loyalty.stamps.manage',
} as const;

export interface LoyaltyReward {
  /** Stamps the customer needs. */
  stamps: number;
  /** Discount on the bill, 1 to 100. */
  percent: number;
}

/** What a company starts with until it saves its own settings. */
export const DEFAULT_LOYALTY_REWARDS: LoyaltyReward[] = [
  { stamps: 4, percent: 50 },
  { stamps: 8, percent: 100 },
];

export const loyaltyModule: ModuleManifest = {
  key: 'loyalty',
  name: 'Loyalty Stamps',
  icon: 'Stamp',
  description: 'A stamp for every customer bill, with discounts when the card fills up.',
  category: 'sales',
  status: 'available',
  version: '1.0.0',
  tenantAvailable: true,
  branchScoped: true,
  optIn: true,
  permissions: [
    ...resourcePermissions('loyalty', 'module', 'Loyalty Stamps', ['view']),
    { key: LOYALTY.manage, module: 'loyalty', resource: 'stamps', action: 'manage', group: 'Loyalty Stamps', label: 'Change stamp rewards and correct customer stamps', special: true },
  ],
  navigation: [{ key: 'loyalty', label: 'Loyalty Stamps', path: '/apps/loyalty', icon: 'Stamp', permission: LOYALTY.view }],
};
