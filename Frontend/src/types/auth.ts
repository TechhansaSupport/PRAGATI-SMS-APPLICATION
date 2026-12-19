export type UserRole = 'store_admin' | 'frontdesk';

export interface VerifiedTenant {
  slug: string;
  storeId: string;
  code: string;
}

export interface VerifiedStore {
  storeId: string;
  slug: string;
  code: string;
  name: string;
  businessType?: string;
  city?: string;
  state?: string;
  status: string;
}

export interface VerifyStoreResponse {
  success: boolean;
  verified: boolean;
  tenant?: VerifiedTenant;
  store?: VerifiedStore;
  code?: string;
  message?: string;
}

export interface AuthenticatedStoreInfo {
  storeId: string;
  slug?: string;
  name: string;
  username?: string;
  code: string;
  owner?: string;
  frontdeskAccessOpen?: boolean;
}

export interface AuthenticatedUserInfo {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: 'frontdesk';
}

export interface LoginResponse {
  success: boolean;
  role: 'admin' | 'frontdesk';
  token: string;
  store?: AuthenticatedStoreInfo;
  user?: AuthenticatedUserInfo;
  code?: string;
  message?: string;
  error?: string;
}

export interface SessionStatusResponse {
  success: boolean;
  valid: boolean;
  role: string;
  adminLoggedIn: boolean;
  frontdeskAccessOpen: boolean;
}

export type AuthErrorCode =
  | 'SLUG_REQUIRED'
  | 'STORE_NOT_FOUND'
  | 'TENANT_SUSPENDED'
  | 'TENANT_EXPIRED'
  | 'TOKEN_INVALID'
  | 'USER_NOT_FOUND'
  | 'ADMIN_SESSION_REPLACED'
  | 'ADMIN_SESSION_REVOKED'
  | 'ADMIN_NOT_LOGGED_IN'
  | 'ADMIN_SESSION_CHANGED'
  | 'FRONTDESK_ACCESS_CLOSED';
