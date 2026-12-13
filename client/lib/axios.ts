import axios from "axios";
import { clearAuth, getToken } from "@/lib/auth";

const AUTH_PUBLIC_PATHS = new Set([
  "/login",
  "/register",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
]);

const normalizePath = (pathname: string): string => {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "");
};

const axiosInstance = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

// ── Request interceptor — attach token automatically ──────
axiosInstance.interceptors.request.use(
  (config) => {
    if (typeof window !== "undefined") {
      const token = getToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// ── Response interceptor — handle 401 globally ────────────
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && typeof window !== "undefined") {
      const errorCode = error.response?.data?.code;
      const currentPath = normalizePath(window.location.pathname);

      // Do NOT clear auth or redirect if user mistyped current password
      // or is already on a public authentication flow route.
      if (
        errorCode !== "INVALID_CURRENT_PASSWORD" &&
        !AUTH_PUBLIC_PATHS.has(currentPath)
      ) {
        clearAuth();
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
