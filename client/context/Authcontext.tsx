"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import axiosInstance from "@/lib/axios";
import {
  clearAuth,
  getStoredUser,
  getToken,
  setStoredUser,
  setToken,
  StoredUser,
} from "@/lib/auth";
import {
  getDefaultLandingRoute,
  hasAllPermissions as checkAllPermissions,
  hasAnyPermission as checkAnyPermission,
  hasPermission as checkPermission,
} from "@/lib/rbac";

// ── Types ─────────────────────────────────────────────────
export interface RegisterResult {
  requiresVerification: boolean;
  email: string;
  message: string;
}

export interface AuthContextValue {
  user: StoredUser | null;
  token: string | null;
  isLoading: boolean;
  isLoggedIn: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string
  ) => Promise<RegisterResult>;
  logout: () => Promise<void>;
  clearLocalSession: (redirectTo?: string) => void;
  refreshUser: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  hasAllPermissions: (permissions: string[]) => boolean;
}

// ── Context ───────────────────────────────────────────────
const AuthContext = createContext<AuthContextValue | null>(null);

// ── Provider ──────────────────────────────────────────────
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  const [user, setUser] = useState<StoredUser | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Hydrate from localStorage + verify/refresh via /api/auth/me
  useEffect(() => {
    let active = true;
    const storedToken = getToken();
    const storedUser = getStoredUser();

    if (!storedToken) {
      Promise.resolve().then(() => {
        if (!active) return;
        setIsLoading(false);
      });
      return () => {
        active = false;
      };
    }

    const hasHydratedPermissions =
      !!storedUser && Array.isArray(storedUser.permissions);

    if (hasHydratedPermissions) {
      Promise.resolve().then(() => {
        if (!active) return;
        setTokenState(storedToken);
        setUser(storedUser);
        setIsLoading(false);
      });
    } else if (storedUser) {
      Promise.resolve().then(() => {
        if (!active) return;
        setTokenState(storedToken);
        setUser(storedUser);
      });
    }

    axiosInstance
      .get("/api/auth/me")
      .then(({ data }) => {
        if (!active) return;
        if (data?.user) {
          setStoredUser(data.user);
          setTokenState(storedToken);
          setUser(data.user);
        }
      })
      .catch(() => {
        if (!active) return;
        if (!hasHydratedPermissions) {
          clearAuth();
          setTokenState(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!active) return;
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // ── Login ───────────────────────────────────────────────
  const login = useCallback(
    async (email: string, password: string) => {
      setIsLoading(true);
      try {
        const { data } = await axiosInstance.post("/api/auth/login", {
          email,
          password,
        });

        setToken(data.token);
        setStoredUser(data.user);
        setTokenState(data.token);
        setUser(data.user);

        router.push(getDefaultLandingRoute(data.user));
      } finally {
        setIsLoading(false);
      }
    },
    [router]
  );

  // ── Register ────────────────────────────────────────────
  const register = useCallback(
    async (
      name: string,
      email: string,
      password: string
    ): Promise<RegisterResult> => {
      setIsLoading(true);
      try {
        const { data } = await axiosInstance.post("/api/auth/register", {
          name,
          email,
          password,
        });

        const requiresVerification = data.requiresVerification !== false;
        if (!requiresVerification && data.token && data.user) {
          setToken(data.token);
          setStoredUser(data.user);
          setTokenState(data.token);
          setUser(data.user);
          router.push(getDefaultLandingRoute(data.user));
        } else {
          router.push(`/verify-email?email=${encodeURIComponent(email)}`);
        }

        return {
          requiresVerification,
          email: data.user?.email || email,
          message:
            data.message ||
            "Registration successful. Please verify your email address.",
        };
      } finally {
        setIsLoading(false);
      }
    },
    [router]
  );

  // ── Clear local session without API call ────────────────
  const clearLocalSession = useCallback(
    (redirectTo = "/login") => {
      clearAuth();
      setTokenState(null);
      setUser(null);
      router.push(redirectTo);
    },
    [router]
  );

  // ── Logout ──────────────────────────────────────────────
  const logout = useCallback(async () => {
    try {
      await axiosInstance.post("/api/auth/logout");
    } catch {
      // Ignore network/401 errors during logout cleanup
    } finally {
      clearAuth();
      setTokenState(null);
      setUser(null);
      router.push("/");
    }
  }, [router]);

  // ── Refresh user from API ───────────────────────────────
  const refreshUser = useCallback(async () => {
    try {
      const { data } = await axiosInstance.get("/api/auth/me");
      if (data?.user) {
        setStoredUser(data.user);
        setUser(data.user);
      }
    } catch {
      clearAuth();
      setTokenState(null);
      setUser(null);
      router.push("/login");
    }
  }, [router]);

  const hasPermission = useCallback(
    (permission: string) => checkPermission(user, permission),
    [user]
  );

  const hasAnyPermission = useCallback(
    (permissions: string[]) => checkAnyPermission(user, permissions),
    [user]
  );

  const hasAllPermissions = useCallback(
    (permissions: string[]) => checkAllPermissions(user, permissions),
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isLoading,
      isLoggedIn: !!token && !!user,
      login,
      register,
      logout,
      clearLocalSession,
      refreshUser,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
    }),
    [
      user,
      token,
      isLoading,
      login,
      register,
      logout,
      clearLocalSession,
      refreshUser,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// ── Raw context export (used by useAuth hook) ─────────────
export { AuthContext };
