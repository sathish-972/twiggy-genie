import { COMMERCE_DEFAULTS, CURRENCY_CODE } from './constants.js';
import type { Coupon, OrderQuote } from './domain.js';

/**
 * Converts a rupee amount (e.g. 249.5) to exact integer paise (24950).
 * Throws on non-finite or negative values.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new RangeError(`Invalid rupee amount: ${String(rupees)}`);
  }
  return Math.round(rupees * 100);
}

/**
 * Converts integer paise to rupees for display/reporting only.
 * Never use floating-point rupees for accounting arithmetic.
 */
export function paiseToRupees(paise: number): number {
  assertSafeNonNegativeInteger(paise, 'paise');
  return paise / 100;
}

/**
 * Formats integer paise as an INR currency string (e.g., "₹249.50").
 */
export function formatINR(paise: number): string {
  assertSafeNonNegativeInteger(paise, 'paise');
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: CURRENCY_CODE,
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function assertSafeNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || !Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe non-negative integer, received ${String(value)}`);
  }
}

/**
 * Calculates a single cart/order line total in integer paise.
 */
export function calculateLineTotalPaise(
  unitPricePaise: number,
  quantity: number,
  customizationDeltaPaise = 0,
): number {
  assertSafeNonNegativeInteger(unitPricePaise, 'unitPricePaise');
  assertSafeNonNegativeInteger(customizationDeltaPaise, 'customizationDeltaPaise');
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new RangeError(`quantity must be a positive integer, received ${String(quantity)}`);
  }
  const perUnit = unitPricePaise + customizationDeltaPaise;
  const total = perUnit * quantity;
  assertSafeNonNegativeInteger(total, 'lineTotalPaise');
  return total;
}

/**
 * Calculates coupon discount in integer paise without exceeding subtotal.
 */
export function calculateDiscountPaise(
  subtotalPaise: number,
  coupon: Coupon | null | undefined,
  now: Date = new Date(),
): number {
  assertSafeNonNegativeInteger(subtotalPaise, 'subtotalPaise');
  if (!coupon || !coupon.isActive) return 0;
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now.getTime()) return 0;
  if (subtotalPaise < coupon.minOrderPaise) return 0;

  let rawDiscount = 0;
  if (coupon.discountType === 'flat_paise') {
    rawDiscount = coupon.value;
  } else {
    // percentage value is expressed in basis points (100 bps = 1%) or whole percent <= 100
    rawDiscount = Math.round((subtotalPaise * coupon.value) / 100);
  }

  const capped =
    coupon.maxDiscountPaise !== undefined && coupon.maxDiscountPaise !== null
      ? Math.min(rawDiscount, coupon.maxDiscountPaise)
      : rawDiscount;

  return Math.max(0, Math.min(capped, subtotalPaise));
}

export interface QuoteInput {
  subtotalPaise: number;
  restaurantDeliveryFeePaise?: number;
  freeDeliveryThresholdPaise?: number;
  taxRateBps?: number;
  coupon?: Coupon | null;
  now?: Date;
}

/**
 * Computes an authoritative integer-paise order quote.
 * Tax is applied to the discounted subtotal (subtotal - discount).
 */
export function calculateOrderQuotePaise(input: QuoteInput): OrderQuote {
  const {
    subtotalPaise,
    restaurantDeliveryFeePaise = COMMERCE_DEFAULTS.DEFAULT_DELIVERY_FEE_PAISE,
    freeDeliveryThresholdPaise = COMMERCE_DEFAULTS.FREE_DELIVERY_THRESHOLD_PAISE,
    taxRateBps = COMMERCE_DEFAULTS.TAX_RATE_BPS,
    coupon = null,
    now = new Date(),
  } = input;

  assertSafeNonNegativeInteger(subtotalPaise, 'subtotalPaise');
  assertSafeNonNegativeInteger(restaurantDeliveryFeePaise, 'restaurantDeliveryFeePaise');
  assertSafeNonNegativeInteger(freeDeliveryThresholdPaise, 'freeDeliveryThresholdPaise');
  assertSafeNonNegativeInteger(taxRateBps, 'taxRateBps');

  const discountPaise = calculateDiscountPaise(subtotalPaise, coupon, now);
  const taxablePaise = subtotalPaise - discountPaise;
  const taxPaise = Math.round((taxablePaise * taxRateBps) / 10_000);
  const deliveryFeePaise =
    subtotalPaise === 0 || subtotalPaise >= freeDeliveryThresholdPaise
      ? 0
      : restaurantDeliveryFeePaise;
  const totalPaise = taxablePaise + taxPaise + deliveryFeePaise;

  return {
    currency: CURRENCY_CODE,
    subtotalPaise,
    discountPaise,
    taxPaise,
    deliveryFeePaise,
    totalPaise,
    appliedCouponCode: discountPaise > 0 && coupon ? coupon.code : null,
  };
}
