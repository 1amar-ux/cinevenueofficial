import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.union([z.string(), z.number()]).default(3000).transform((val) => typeof val === "number" ? val : parseInt(String(val), 10) || 3000),
  API_PREFIX: z.string().default("/api/v1"),
  
  // Database & Cache
  DATABASE_URL: z.string().optional().default("postgresql://postgres:postgres@localhost:5432/cinevenue"),
  DIRECT_URL: z.string().optional(),
  REDIS_URL: z.string().optional().default("redis://localhost:6379"),
  
  // Authentication & Security
  JWT_ACCESS_SECRET: z.string().default("cinevenue_dev_access_jwt_secret_key_991823"),
  JWT_REFRESH_SECRET: z.string().default("cinevenue_dev_refresh_jwt_secret_key_882714"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("1h"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  ADMIN_PASSCODE: z.string().optional(),
  SUPER_ADMIN_PASSWORD: z.string().optional(),
  SUPER_ADMIN_PASSWORD_HASH: z.string().optional(),
  SUPER_ADMIN_EMAIL: z.string().optional().default("superadmin@cinevenue.com"),
  SUPER_ADMIN_OTP_EMAIL: z.string().email().optional(),
  ADMIN_OTP_ENABLED: z.string().optional().default("false"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_CALLBACK_URL: z.string().optional(),
  
  // Payment Gateways (Razorpay & Cashfree)
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_ENV: z.enum(["TEST", "LIVE"]).default("TEST"),
  CASHFREE_APP_ID: z.string().optional(),
  CASHFREE_SECRET_KEY: z.string().optional(),
  CASHFREE_ENV: z.enum(["TEST", "PROD"]).default("TEST"),
  CASHFREE_API_VERSION: z.string().default("2023-08-01"),
  DEFAULT_PAYMENT_GATEWAY: z.enum(["CASHFREE", "RAZORPAY"]).default("RAZORPAY"),
  
  // AI Service
  GEMINI_API_KEY: z.string().optional(),
  
  // Supabase Platform
  SUPABASE_URL: z.string().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
  SUPABASE_SECRET_KEY: z.string().optional(),
  
  // Cloudinary Cloud Media Gateway
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_UPLOAD_PRESET: z.string().optional(),
  
  // Email & SMTP Notification Gateway
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM: z.string().optional(),
  SENDGRID_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.union([z.string(), z.number()]).optional().transform((val) => val ? Number(val) : 587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.string().optional().default("false"),
  SMTP_FROM: z.string().optional(),
  EMAIL_USER: z.string().optional(),
  EMAIL_PASS: z.string().optional(),

  // CORS & Network
  CORS_ORIGIN: z.string().default("*"),
  FRONTEND_URL: z.string().optional().default("http://localhost:3000")
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.warn("⚠️ Environment configuration validation warning:", parsedEnv.error.format());
}

export const env = parsedEnv.success ? parsedEnv.data : envSchema.parse({});

export interface ProductionAuditResult {
  isReady: boolean;
  environment: string;
  errors: string[];
  warnings: string[];
}

export function checkProductionReadiness(): ProductionAuditResult {
  const isProd = process.env.NODE_ENV === "production";
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. JWT Security Validation
  const accessSecret = process.env.JWT_ACCESS_SECRET || env.JWT_ACCESS_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET || env.JWT_REFRESH_SECRET;

  if (isProd) {
    if (!accessSecret || accessSecret.includes("dev_access") || accessSecret.length < 32) {
      errors.push("Production requires a high-entropy JWT_ACCESS_SECRET (minimum 32 characters, no dev default).");
    }
    if (!refreshSecret || refreshSecret.includes("dev_refresh") || refreshSecret.length < 32) {
      errors.push("Production requires a high-entropy JWT_REFRESH_SECRET (minimum 32 characters, no dev default).");
    }
    if (!process.env.CORS_ORIGIN || process.env.CORS_ORIGIN === "*" || env.CORS_ORIGIN === "*") {
      warnings.push("CORS_ORIGIN is not explicitly restricted; using built-in CineVenue domain allowlist.");
    }
  } else {
    if (!accessSecret || accessSecret.length < 16) {
      warnings.push("JWT_ACCESS_SECRET is short; recommend >= 32 characters.");
    }
  }

  // 2. Gateway Credentials Audit
  if (isProd && env.RAZORPAY_ENV === "LIVE") {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      errors.push("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required when RAZORPAY_ENV='LIVE'.");
    }
  }

  if (isProd && env.CASHFREE_ENV === "PROD") {
    if (!env.CASHFREE_APP_ID || !env.CASHFREE_SECRET_KEY) {
      errors.push("CASHFREE_APP_ID and CASHFREE_SECRET_KEY are required when CASHFREE_ENV='PROD'.");
    }
  }

  // 3. Admin Passcode Audit
  if (isProd) {
    const adminPasscode = process.env.ADMIN_PASSCODE;
    const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD;
    if ((!adminPasscode || adminPasscode === "8888" || adminPasscode === "admin8888") && !superAdminPassword) {
      warnings.push("ADMIN_PASSCODE / SUPER_ADMIN_PASSWORD not set; passcode-based direct admin login is disabled.");
    }
  }

  return {
    isReady: errors.length === 0,
    environment: isProd ? "production" : "development",
    errors,
    warnings
  };
}

export function assertProductionReadiness(): ProductionAuditResult {
  const audit = checkProductionReadiness();
  if (!audit.isReady && audit.environment === "production") {
    const errorList = audit.errors.map((e) => `  - ${e}`).join("\n");
    const fatalMsg = `[FATAL: Production Readiness Audit Failed]\n${errorList}`;
    console.error(fatalMsg);
    throw new Error(fatalMsg);
  }
  if (audit.warnings.length > 0) {
    audit.warnings.forEach((w) => console.warn(`[Startup Warning] ${w}`));
  }
  return audit;
}

