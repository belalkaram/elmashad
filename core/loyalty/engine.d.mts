export interface LoyaltySettings {
  earnRate: number;
  pointValue: number;
  minRedeem: number;
  maxRedeemPct: number;
  expireMonths: number;
  earnSources: string[];
}

export interface LoyaltyRule {
  id: string;
  version?: number;
  name: string;
  scopeType: 'all' | 'customers' | 'groups';
  scopeIds: string[];
  conditionType: 'none' | 'min_orders' | 'every_nth' | 'min_spent' | 'min_invoice';
  conditionValue: number;
  rewardType: 'percent' | 'fixed' | 'bonus_points' | 'multiplier';
  rewardValue: number;
  maxDiscount?: number;
  sources?: string[];
  stackable?: boolean;
  priority?: number;
  startsAt?: string | null;
  endsAt?: string | null;
  active?: boolean;
}

export interface LoyaltyEvaluation {
  loyaltyDiscount: number;
  manualDiscount: number;
  applied: Array<{
    id: string;
    version: number;
    name: string;
    rewardType: string;
    rewardValue: number;
    amount: number;
  }>;
  redeemPoints: number;
  redeemValue: number;
  netPayable: number;
  pointsEarned: number;
  maxRedeemablePoints?: number;
  nextReward: { ruleId: string; ruleName: string; ordersLeft: number } | null;
  errors: Array<{ code: string; message: string }>;
}

export const DEFAULT_LOYALTY_SETTINGS: LoyaltySettings;
export function normalizePhone(raw: unknown): string;
export function describeRuleAr(rule: LoyaltyRule): string;
export function evaluateLoyalty(input: {
  rules?: LoyaltyRule[];
  settings?: Partial<LoyaltySettings>;
  customer?: {
    id: string;
    groupIds?: string[];
    ordersCount?: number;
    totalSpent?: number;
    pointsBalance?: number;
  } | null;
  sale?: { subtotal: number; source?: string; at?: string };
  manualDiscount?: number;
  manualDiscountType?: 'fixed' | 'percent';
  manualDiscountValue?: number | null;
  redeemPoints?: number;
}): LoyaltyEvaluation;
