const TOKEN_KEY = "token";
const USER_KEY = "user";

export interface StoredUser {
  id: string;
  _id?: string;
  name: string;
  email: string;
  role?: string;
  roleDisplayName?: string;
  permissions?: string[];
  isActive?: boolean;
  isEmailVerified?: boolean;
  emailVerifiedAt?: string | null;
  passwordChangedAt?: string | null;
  createdAt?: string;
}

// ── Token ─────────────────────────────────────────────────
export const getToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
};

export const setToken = (token: string): void => {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
};

export const removeToken = (): void => {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
};

// ── User ──────────────────────────────────────────────────
export const getStoredUser = (): StoredUser | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as StoredUser) : null;
  } catch {
    return null;
  }
};

export const setStoredUser = (user: StoredUser): void => {
  if (typeof window === "undefined") return;
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const removeStoredUser = (): void => {
  if (typeof window === "undefined") return;
  localStorage.removeItem(USER_KEY);
};

// ── Combined ──────────────────────────────────────────────
export const clearAuth = (): void => {
  removeToken();
  removeStoredUser();
};

export const isAuthenticated = (): boolean => !!getToken();
