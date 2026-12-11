export type OrderStatusValue =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'EXPIRED';

const ALLOWED_TRANSITIONS: Record<OrderStatusValue, ReadonlySet<OrderStatusValue>> = {
  PENDING_PAYMENT: new Set<OrderStatusValue>(['CONFIRMED', 'EXPIRED', 'CANCELLED']),
  CONFIRMED: new Set<OrderStatusValue>(['PROCESSING', 'CANCELLED']),
  PROCESSING: new Set<OrderStatusValue>(['SHIPPED', 'CANCELLED']),
  SHIPPED: new Set<OrderStatusValue>(['DELIVERED']),
  DELIVERED: new Set<OrderStatusValue>([]),
  CANCELLED: new Set<OrderStatusValue>([]),
  EXPIRED: new Set<OrderStatusValue>([]),
};

export function canTransitionOrderStatus(
  from: OrderStatusValue,
  to: OrderStatusValue,
  isDigitalOnly = false,
): boolean {
  if (from === 'CONFIRMED' && to === 'DELIVERED' && isDigitalOnly) {
    return true;
  }
  return ALLOWED_TRANSITIONS[from].has(to);
}

export function shouldReleaseStockOnCancel(from: OrderStatusValue): boolean {
  return from === 'PENDING_PAYMENT' || from === 'CONFIRMED' || from === 'PROCESSING';
}
