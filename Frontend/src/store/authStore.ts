import { create } from 'zustand';

import type {
  AuthenticatedStoreInfo,
  AuthenticatedUserInfo,
  UserRole,
  VerifiedStore,
} from '@/src/types/auth';
import {
  STORAGE_KEYS,
  deleteSecureItem,
  getSecureItem,
  setSecureItem,
} from '@/src/utils/storage';

interface PersistedSession {
  role: UserRole;
  slug: string;
  store: AuthenticatedStoreInfo | null;
  user: AuthenticatedUserInfo | null;
}

type TenantCacheResetListener = () => void;
const tenantCacheResetListeners = new Set<TenantCacheResetListener>();

export function registerTenantCacheResetListener(listener: TenantCacheResetListener): () => void {
  tenantCacheResetListeners.add(listener);
  return () => {
    tenantCacheResetListeners.delete(listener);
  };
}

function clearAllTenantCaches(): void {
  tenantCacheResetListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore listener errors during teardown
    }
  });
}

interface AuthState {
  isHydrated: boolean;
  token: string | null;
  role: UserRole | null;
  slug: string | null;
  store: AuthenticatedStoreInfo | null;
  user: AuthenticatedUserInfo | null;
  verifiedStore: VerifiedStore | null;
  rememberMe: boolean;
  rememberedSlug: string;
  rememberedUsername: string;
  sessionNotice: string | null;

  hydrate: () => Promise<void>;
  setVerifiedStore: (store: VerifiedStore | null) => void;
  clearVerifiedStore: () => void;
  setSessionNotice: (notice: string | null) => void;
  setFrontdeskAccessOpen: (isOpen: boolean) => Promise<void>;
  setAuthenticatedSession: (params: {
    token: string;
    role: UserRole;
    slug: string;
    store: AuthenticatedStoreInfo | null;
    user: AuthenticatedUserInfo | null;
    rememberMe: boolean;
    username: string;
  }) => Promise<void>;
  clearSession: (notice?: string | null) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isHydrated: false,
  token: null,
  role: null,
  slug: null,
  store: null,
  user: null,
  verifiedStore: null,
  rememberMe: false,
  rememberedSlug: '',
  rememberedUsername: '',
  sessionNotice: null,

  hydrate: async () => {
    try {
      const [token, sessionRaw, rememberedSlug, rememberedUsername] = await Promise.all([
        getSecureItem(STORAGE_KEYS.AUTH_TOKEN),
        getSecureItem(STORAGE_KEYS.AUTH_SESSION),
        getSecureItem(STORAGE_KEYS.REMEMBERED_SLUG),
        getSecureItem(STORAGE_KEYS.REMEMBERED_USERNAME),
      ]);

      let parsedSession: PersistedSession | null = null;
      if (sessionRaw) {
        try {
          parsedSession = JSON.parse(sessionRaw) as PersistedSession;
        } catch {
          parsedSession = null;
        }
      }

      if (token && parsedSession?.role && parsedSession?.slug) {
        set({
          isHydrated: true,
          token,
          role: parsedSession.role,
          slug: parsedSession.slug,
          store: parsedSession.store,
          user: parsedSession.user,
          rememberMe: Boolean(rememberedUsername),
          rememberedSlug: rememberedSlug ?? parsedSession.slug,
          rememberedUsername: rememberedUsername ?? '',
        });
        return;
      }

      // Clean partial/corrupt auth state if token or session is incomplete
      if (token || sessionRaw) {
        await Promise.all([
          deleteSecureItem(STORAGE_KEYS.AUTH_TOKEN),
          deleteSecureItem(STORAGE_KEYS.AUTH_SESSION),
        ]);
      }

      set({
        isHydrated: true,
        token: null,
        role: null,
        slug: null,
        store: null,
        user: null,
        rememberMe: Boolean(rememberedUsername),
        rememberedSlug: rememberedSlug ?? '',
        rememberedUsername: rememberedUsername ?? '',
      });
    } catch {
      set({ isHydrated: true });
    }
  },

  setVerifiedStore: (verifiedStore) => {
    set({ verifiedStore, sessionNotice: null });
  },

  clearVerifiedStore: () => {
    set({ verifiedStore: null });
  },

  setSessionNotice: (sessionNotice) => {
    set({ sessionNotice });
  },

  setFrontdeskAccessOpen: async (isOpen) => {
    const current = get();
    if (!current.store) return;
    const updatedStore: AuthenticatedStoreInfo = {
      ...current.store,
      frontdeskAccessOpen: isOpen,
    };
    set({ store: updatedStore });

    if (current.role && current.slug) {
      const payload: PersistedSession = {
        role: current.role,
        slug: current.slug,
        store: updatedStore,
        user: current.user,
      };
      await setSecureItem(STORAGE_KEYS.AUTH_SESSION, JSON.stringify(payload));
    }
  },

  setAuthenticatedSession: async ({
    token,
    role,
    slug,
    store,
    user,
    rememberMe,
    username,
  }) => {
    const previousSlug = get().slug;
    if (previousSlug && previousSlug !== slug) {
      clearAllTenantCaches();
    }

    const sessionPayload: PersistedSession = {
      role,
      slug,
      store,
      user,
    };

    const ops: Promise<void>[] = [
      setSecureItem(STORAGE_KEYS.AUTH_TOKEN, token),
      setSecureItem(STORAGE_KEYS.AUTH_SESSION, JSON.stringify(sessionPayload)),
    ];

    if (rememberMe) {
      ops.push(setSecureItem(STORAGE_KEYS.REMEMBERED_SLUG, slug));
      ops.push(setSecureItem(STORAGE_KEYS.REMEMBERED_USERNAME, username));
    } else {
      ops.push(deleteSecureItem(STORAGE_KEYS.REMEMBERED_SLUG));
      ops.push(deleteSecureItem(STORAGE_KEYS.REMEMBERED_USERNAME));
    }

    await Promise.all(ops);

    set({
      token,
      role,
      slug,
      store,
      user,
      verifiedStore: null,
      rememberMe,
      rememberedSlug: rememberMe ? slug : '',
      rememberedUsername: rememberMe ? username : '',
      sessionNotice: null,
    });
  },

  clearSession: async (notice = null) => {
    clearAllTenantCaches();
    await Promise.all([
      deleteSecureItem(STORAGE_KEYS.AUTH_TOKEN),
      deleteSecureItem(STORAGE_KEYS.AUTH_SESSION),
    ]);

    set({
      token: null,
      role: null,
      slug: null,
      store: null,
      user: null,
      verifiedStore: null,
      sessionNotice: notice,
    });
  },
}));
