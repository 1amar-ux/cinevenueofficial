import { Router } from "express";
import { authController } from "./auth.controller";
import { validate } from "../../middleware/validate";
import { authenticate } from "../../middleware/auth";
import {
  registerSchema,
  signupInitiateSchema,
  loginSchema,
  refreshTokenSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  googleAuthSchema,
  updateProfileSchema,
  sendOtpSchema,
  verifyOtpSchema
} from "./auth.validation";

const router = Router();

router.post("/signup/initiate", validate({ body: signupInitiateSchema }), authController.initiateSignup);
router.post("/register", validate({ body: registerSchema }), authController.register);
router.post("/login", validate({ body: loginSchema }), authController.login);
router.get("/verify-email", authController.verifyEmail);
router.post("/resend-verification", authController.resendVerification);
router.post("/send-otp", validate({ body: sendOtpSchema }), authController.sendOtp);
router.post("/verify-otp", validate({ body: verifyOtpSchema }), authController.verifyOtp);
router.post("/verify-admin-otp", authController.verifyAdminOtp);
router.post("/resend-admin-otp", authController.resendAdminOtp);
router.post("/google", validate({ body: googleAuthSchema }), authController.googleLogin);
router.post("/oauth", validate({ body: googleAuthSchema }), authController.googleLogin);
router.post("/sync", validate({ body: googleAuthSchema }), authController.googleLogin);
router.post("/callback/google", validate({ body: googleAuthSchema }), authController.googleLogin);
router.post("/google/callback", validate({ body: googleAuthSchema }), authController.googleLogin);
router.post("/callback", validate({ body: googleAuthSchema }), authController.googleLogin);
router.get("/google", authController.googleLoginRedirect);
router.get("/google/callback", authController.handleGoogleCallback);
router.get("/callback/google", authController.handleGoogleCallback);
router.get("/callback", authController.handleGoogleCallback);
router.post("/refresh", validate({ body: refreshTokenSchema }), authController.refresh);
router.post("/logout", authController.logout);
router.get("/me", authenticate, authController.getMe);
router.put(["/me", "/profile"], authenticate, validate({ body: updateProfileSchema }), authController.updateMe);
router.patch(["/me", "/profile"], authenticate, validate({ body: updateProfileSchema }), authController.updateMe);
router.post("/forgot-password", validate({ body: forgotPasswordSchema }), authController.forgotPassword);
router.post("/reset-password", validate({ body: resetPasswordSchema }), authController.resetPassword);

export default router;
