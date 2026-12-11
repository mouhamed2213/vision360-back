export type UserRole = 'SUPER_ADMIN' | 'CATALOG_MANAGER' | 'LOGISTICS' | 'ACCOUNTANT' | 'CUSTOMER';

export type Permission =
  | 'sectors:read'
  | 'sectors:manage'
  | 'categories:read'
  | 'categories:manage'
  | 'attributes:read'
  | 'attributes:manage'
  | 'products:read'
  | 'products:manage'
  | 'stock:read'
  | 'stock:manage'
  | 'orders:read'
  | 'orders:manage'
  | 'orders:update_status'
  | 'payments:read'
  | 'payments:manage'
  | 'payments:collect_cod'
  | 'payments:reconcile'
  | 'shipping:read'
  | 'shipping:manage'
  | 'users:manage'
  | 'dashboard:full'
  | 'dashboard:catalog'
  | 'dashboard:logistics'
  | 'dashboard:finance';

const ALL_PERMISSIONS: readonly Permission[] = [
  'sectors:read',
  'sectors:manage',
  'categories:read',
  'categories:manage',
  'attributes:read',
  'attributes:manage',
  'products:read',
  'products:manage',
  'stock:read',
  'stock:manage',
  'orders:read',
  'orders:manage',
  'orders:update_status',
  'payments:read',
  'payments:manage',
  'payments:collect_cod',
  'payments:reconcile',
  'shipping:read',
  'shipping:manage',
  'users:manage',
  'dashboard:full',
  'dashboard:catalog',
  'dashboard:logistics',
  'dashboard:finance',
];

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  SUPER_ADMIN: new Set<Permission>(ALL_PERMISSIONS),
  CATALOG_MANAGER: new Set<Permission>([
    'sectors:read',
    'sectors:manage',
    'categories:read',
    'categories:manage',
    'attributes:read',
    'attributes:manage',
    'products:read',
    'products:manage',
    'stock:read',
    'dashboard:catalog',
  ]),
  LOGISTICS: new Set<Permission>([
    'sectors:read',
    'categories:read',
    'attributes:read',
    'products:read',
    'stock:read',
    'stock:manage',
    'orders:read',
    'orders:update_status',
    'payments:collect_cod',
    'shipping:read',
    'shipping:manage',
    'dashboard:logistics',
  ]),
  ACCOUNTANT: new Set<Permission>([
    'products:read',
    'stock:read',
    'orders:read',
    'payments:read',
    'payments:reconcile',
    'shipping:read',
    'dashboard:finance',
  ]),
  CUSTOMER: new Set<Permission>([]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}
