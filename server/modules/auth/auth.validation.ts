import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().email("Please provide a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters long"),
  confirmPassword: z.string().optional(),
  name: z.string().min(2, "Name must be at least 2 characters long"),
  mobile: z.string().optional().nullable().or(z.literal("")),
  otpVerificationToken: z.string().optional(),
  dateOfBirth: z.coerce.date().optional(),
  profileImageUrl: z.string().url().optional()
}).refine((data) => !data.confirmPassword || data.confirmPassword === data.password, {
  message: "Passwords do not match.",
  path: ["confirmPassword"]
});

export const signupInitiateSchema = z.object({
  email: z.string().email("Please provide a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters long"),
  confirmPassword: z.string().optional(),
  name: z.string().min(2, "Name must be at least 2 characters long"),
  mobile: z.string().regex(/^\+?[0-9\s()-]{8,16}$/, "Please provide a valid mobile number").optional().nullable().or(z.literal(""))
}).refine((data) => !data.confirmPassword || data.confirmPassword === data.password, {
  message: "Passwords do not match.",
  path: ["confirmPassword"]
});

export const loginSchema = z.object({
  identifier: z.string().optional(),
  email: z.string().optional(),
  mobile: z.string().optional(),
  password: z.string().min(1, "Password is required"),
  requireAdminOtp: z.boolean().optional()
}).refine(data => Boolean(data.identifier || data.email || data.mobile), {
  message: "Email or mobile number is required",
  path: ["identifier"]
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required").optional()
});

export const forgotPasswordSchema = z.object({
  email: z.string().optional(),
  identifier: z.string().optional()
}).refine(data => !!(data.email || data.identifier), {
  message: "Please provide your email address or mobile number"
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token or code is required"),
  newPassword: z.string().min(6, "New password must be at least 6 characters long"),
  identifier: z.string().optional()
});

export const googleAuthSchema = z.object({
  idToken: z.string().optional(),
  accessToken: z.string().optional(),
  code: z.string().optional(),
  state: z.string().optional(),
  supabaseUserId: z.string().optional(),
  email: z.string().email("Please provide a valid email address").optional(),
  name: z.string().optional(),
  profileImageUrl: z.string().optional().nullable(),
  mobile: z.string().optional().nullable()
}).passthrough().refine(data => Boolean(data.idToken || data.accessToken || data.code || data.email), {
  message: "A valid cryptographic provider token (idToken), authorization code, or authenticated session identity is required",
  path: ["idToken"]
});

export const updateProfileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters long").max(100, "Name must not exceed 100 characters").optional(),
  mobile: z.string().regex(/^[0-9+ -]{10,15}$/, "Please provide a valid 10-digit mobile number").optional().nullable().or(z.literal("")),
  profileImageUrl: z.string().url("Please provide a valid avatar URL").optional().nullable().or(z.literal(""))
}).strict();

export const sendOtpSchema = z.object({
  identifier: z.string().min(3, "Identifier (email or mobile number) is required"),
  email: z.string().email("Please provide a valid email address").optional(),
  mobile: z.string().optional(),
  name: z.string().optional(),
  type: z.enum(["VERIFY_ACCOUNT", "LOGIN", "SIGNUP", "RESET_PASSWORD"]).optional().default("VERIFY_ACCOUNT")
});

export const verifyOtpSchema = z.object({
  identifier: z.string().min(3, "Identifier is required"),
  otp: z.string().regex(/^\d{4}$/, "Verification code must be exactly 4 digits"),
  challengeToken: z.string().optional()
});


