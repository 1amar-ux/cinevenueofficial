import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosError } from "axios";

import { Capacitor } from "@capacitor/core";

export function resolveApiBaseUrl(): string {
  const envUrl = (import.meta as any).env?.VITE_API_URL;
  if (envUrl && typeof envUrl === "string" && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/, "") + "/api/v1";
  }
  if (typeof window !== "undefined") {
    const isNative = (typeof Capacitor !== "undefined" && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) ||
      (window as any).Capacitor?.isNativePlatform?.() ||
      window.location.origin.startsWith("capacitor://") ||
      window.location.origin.startsWith("ionic://") ||
      (window.location.hostname === "localhost" && window.location.port === "");

    if (isNative) {
      return "https://cinevenue.com/api/v1";
    }
  }
  return "/api/v1";
}

const API_BASE_URL = resolveApiBaseUrl();

class ApiClient {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      withCredentials: true,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache"
      },
      timeout: 15000
    });

    // Request Interceptor: attach JWT Bearer token and admin passcode header if present
    this.client.interceptors.request.use(
      (config) => {
        if (typeof window !== "undefined") {
          const token =
            localStorage.getItem("cine_access_token") ||
            localStorage.getItem("cine_auth_token") ||
            localStorage.getItem("adminToken") ||
            localStorage.getItem("token");
          if (token && config.headers && !config.headers.Authorization) {
            config.headers.Authorization = `Bearer ${token}`;
          }

          const passcode = localStorage.getItem("cine_admin_passcode");
          if (passcode && config.headers) {
            (config.headers as any)["x-admin-passcode"] = passcode;
          }
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response Interceptor: refreshes session once on 401 using stored refresh token and cookies
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };
        const reqUrl = String(originalRequest?.url || "");
        const skipRefresh = /\/auth\/(login|register|signup\/initiate|send-otp|verify-otp|forgot-password|reset-password|refresh)/.test(reqUrl);

        if (error.response?.status === 401 && !originalRequest._retry && !skipRefresh && typeof window !== "undefined") {
          originalRequest._retry = true;
          try {
            const storedRefreshToken = localStorage.getItem("cine_refresh_token") || localStorage.getItem("refreshToken");
            const res = await axios.post(
              `${API_BASE_URL}/auth/refresh`,
              storedRefreshToken ? { refreshToken: storedRefreshToken } : {},
              { withCredentials: true }
            );
            if (res.data?.success) {
              const tokens = res.data?.data?.tokens || res.data?.tokens;
              const newAccessToken = tokens?.accessToken || res.data?.token;
              const newRefreshToken = tokens?.refreshToken;
              if (newAccessToken) {
                localStorage.setItem("cine_access_token", newAccessToken);
                localStorage.setItem("cine_auth_token", newAccessToken);
                if (originalRequest.headers) {
                  originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
                }
              }
              if (newRefreshToken) {
                localStorage.setItem("cine_refresh_token", newRefreshToken);
              }
              return this.client(originalRequest);
            }
          } catch {
            // Clean up stale session if refresh token has expired or is revoked
            localStorage.removeItem("cine_access_token");
            localStorage.removeItem("cine_auth_token");
            localStorage.removeItem("cine_refresh_token");
            localStorage.removeItem("cine_user_email");
          }
        }

        return Promise.reject(error);
      }
    );
  }

  public get<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.client.get<T>(url, config);
  }

  public post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.client.post<T>(url, data, config);
  }

  public put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.client.put<T>(url, data, config);
  }

  public patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.client.patch<T>(url, data, config);
  }

  public delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return this.client.delete<T>(url, config);
  }
}

export const apiClient = new ApiClient();
export default apiClient;
