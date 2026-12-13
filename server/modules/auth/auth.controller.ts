import { Request, Response, NextFunction } from "express";
import { authService, isAdminOtpEnabled } from "./auth.service";
import { UnauthorizedError } from "../../shared/errors";
import { auditEntryLogService } from "../../services/auditEntryLogService";
import { env } from "../../config/env";
import { logger } from "../../shared/logger";

export class AuthController {
  private setSessionCookies = (res: Response, tokens: { accessToken: string; refreshToken: string }) => {
    const secure = process.env.NODE_ENV === "production";
    const base = { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
    res.cookie("cine_access_token", tokens.accessToken, { ...base, maxAge: 60 * 60 * 1000 });
    res.cookie("cine_refresh_token", tokens.refreshToken, { ...base, maxAge: 7 * 24 * 60 * 60 * 1000 });
  };

  public initiateSignup = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await authService.initiateSignup(req.body);
      auditEntryLogService.recordAuthEvent({
        activity: "SIGNUP_OTP_DISPATCHED",
        status: "SUCCESS",
        actorEmail: req.body?.email,
        actorRole: "CUSTOMER",
        details: `Signup verification OTP dispatched for ${req.body?.email || "unknown"}`,
        req
      });
      return res.json(result);
    } catch (error: any) {
      auditEntryLogService.recordAuthEvent({
        activity: "SIGNUP_OTP_DISPATCHED",
        status: "FAILED",
        severity: "WARNING",
        actorEmail: req.body?.email,
        actorRole: "CUSTOMER",
        details: `Signup verification initiation failed for ${req.body?.email || "unknown"}: ${error.message}`,
        req
      });
      next(error);
    }
  };

  public register = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await authService.register(req.body);
      this.setSessionCookies(res, result.tokens);
      auditEntryLogService.recordAuthEvent({
        activity: "USER_REGISTER",
        status: "SUCCESS",
        actorId: result.user?.id,
        actorName: result.user?.name,
        actorEmail: result.user?.email,
        actorRole: result.user?.role || "CUSTOMER",
        details: `New account registered for ${result.user?.email}`,
        req
      });
      return res.status(201).json({
        success: true,
        message: "Your account has been created. Please verify your email address to continue.",
        token: result.tokens.accessToken,
        data: { user: result.user, tokens: result.tokens, verificationToken: result.verificationToken }
      });
    } catch (error: any) {
      auditEntryLogService.recordAuthEvent({
        activity: "USER_REGISTER",
        status: "FAILED",
        severity: "WARNING",
        actorEmail: req.body?.email,
        actorRole: "CUSTOMER",
        details: `Registration failed for ${req.body?.email || "unknown"}: ${error.message}`,
        req
      });
      next(error);
    }
  };

  public login = async (req: Request, res: Response, next: NextFunction) => {
    const identifier = req.body?.identifier || req.body?.email || req.body?.mobile;
    try {
      const result = await authService.login({ ...req.body, identifier });
      const isAdminRole = result.user?.role === "SUPER_ADMIN" || result.user?.role === "ADMIN";
      // Admin OTP can be restored with ADMIN_OTP_ENABLED=true. Preserve the
      // existing explicit MFA request behavior for this legacy auth route.
      if (isAdminRole && isAdminOtpEnabled() && req.body?.requireAdminOtp === true) {
        const mfa = await authService.issueAdminOtpChallenge(result.user);
        auditEntryLogService.recordAuthEvent({
          activity: "SUPER_ADMIN_OTP_CHALLENGE",
          status: "SUCCESS",
          actorId: result.user?.id,
          actorName: result.user?.name,
          actorEmail: result.user?.email,
          actorRole: result.user?.role,
          details: `Super Admin password verified; awaiting 4-digit OTP challenge for ${identifier}`,
          req
        });
        return res.json({
          success: true,
          message: mfa.message,
          ...mfa,
          data: {
            ...mfa,
            user: { email: result.user.email, role: result.user.role, name: result.user.name }
          }
        });
      }

      this.setSessionCookies(res, result.tokens);
      auditEntryLogService.recordAuthEvent({
        activity: "LOGIN_SUCCESS",
        status: "SUCCESS",
        actorId: result.user?.id,
        actorName: result.user?.name,
        actorEmail: result.user?.email,
        actorRole: result.user?.role || "CUSTOMER",
        details: `User logged in successfully via identifier: ${identifier}`,
        req
      });
      return res.json({
        success: true,
        message: "Login successful",
        token: result.tokens.accessToken,
        data: { user: result.user, tokens: result.tokens }
      });
    } catch (error: any) {
      auditEntryLogService.recordAuthEvent({
        activity: "LOGIN_FAILED",
        status: "FAILED",
        severity: "WARNING",
        actorEmail: typeof identifier === "string" ? identifier : undefined,
        actorRole: "ANONYMOUS",
        details: `Login failed for identifier: ${identifier} - ${error.message}`,
        req
      });
      next(error);
    }
  };

  public verifyEmail = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = String(req.query.token || "");
      const result = await authService.verifyEmail(token);
      return res.json({ success: true, message: result.message });
    } catch (error) {
      next(error);
    }
  };

  public resendVerification = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await authService.resendVerification(String(req.body?.email || ""));
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public handleGoogleCallback = async (req: Request, res: Response, next: NextFunction) => {
    const frontendUrl = env.FRONTEND_URL || "http://localhost:3000";
    try {
      const { code, error, error_description } = req.query as { code?: string; error?: string; error_description?: string };

      if (error) {
        logger.warn(`[Auth:Google] Provider returned error on callback: ${error} - ${error_description}`);
        const errMsg = encodeURIComponent(error_description || error || "Google authentication was cancelled.");
        return res.redirect(`${frontendUrl}/?authError=${errMsg}`);
      }

      if (code) {
        const result = await authService.googleLogin({ code: String(code) });
        this.setSessionCookies(res, result.tokens);
        return res.redirect(`${frontendUrl}/?authSuccess=true&email=${encodeURIComponent(result.user.email)}`);
      }

      return this.googleLoginRedirect(req, res, next);
    } catch (err: any) {
      logger.error(`[Auth:Google] Callback error: ${err.message}`, err);
      const errMsg = encodeURIComponent(err.message || "Failed to complete Google authentication.");
      return res.redirect(`${frontendUrl}/?authError=${errMsg}`);
    }
  };

  public googleLoginRedirect = async (req: Request, res: Response, next: NextFunction) => {
    try {
      // If code or error arrived on this endpoint directly, route to callback handler
      if (req.query?.code || req.query?.error) {
        return this.handleGoogleCallback(req, res, next);
      }
      const redirectUrl = await authService.getGoogleAuthRedirectUrl();
      return res.redirect(redirectUrl);
    } catch (error: any) {
      // In production, if Google OAuth credentials are not set, redirect back gracefully to the app with clear feedback
      const referer = (req.headers.referer as string) || "/booking";
      const separator = referer.includes("?") ? "&" : "?";
      const friendlyMsg = encodeURIComponent("Google Sign-In is not currently configured in production. Please use Email & Password to create an account or sign in.");
      return res.redirect(`${referer}${separator}authError=${friendlyMsg}`);
    }
  };

  public googleLogin = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { idToken, accessToken, code, state, supabaseUserId, email, name, profileImageUrl, mobile } = req.body || {};
      const result = await authService.googleLogin({
        idToken: idToken || accessToken,
        accessToken: accessToken || idToken,
        code,
        state,
        supabaseUserId,
        email,
        name,
        profileImageUrl,
        mobile
      });
      this.setSessionCookies(res, result.tokens);
      auditEntryLogService.recordAuthEvent({
        activity: "LOGIN_GOOGLE",
        status: "SUCCESS",
        actorId: result.user?.id,
        actorName: result.user?.name,
        actorEmail: result.user?.email,
        actorRole: result.user?.role || "CUSTOMER",
        details: `Google authentication successful for ${result.user?.email}`,
        req
      });
      return res.json({
        success: true,
        message: "Google authentication successful",
        data: {
          user: result.user,
          tokens: result.tokens
        }
      });
    } catch (error) {
      next(error);
    }
  };

  public refresh = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refreshToken = req.body.refreshToken || req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith("cine_refresh_token="))?.split("=")[1];
      if (!refreshToken) {
        throw new UnauthorizedError("Refresh token is required");
      }
      const tokens = await authService.refreshToken(refreshToken);
      this.setSessionCookies(res, tokens);
      auditEntryLogService.recordAuthEvent({
        activity: "TOKEN_REFRESH",
        status: "SUCCESS",
        details: "User refreshed access token session",
        req
      });
      return res.json({
        success: true,
        message: "Session refreshed successfully",
        token: tokens.accessToken,
        data: {
          tokens: {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken
          }
        }
      });
    } catch (error) {
      next(error);
    }
  };

  public logout = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refreshToken = req.body.refreshToken || req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith("cine_refresh_token="))?.split("=")[1];
      const result = await authService.logout(refreshToken);
      res.clearCookie("cine_access_token", { path: "/" });
      res.clearCookie("cine_refresh_token", { path: "/" });
      auditEntryLogService.recordAuthEvent({
        activity: "LOGOUT",
        status: "SUCCESS",
        actorId: req.user?.userId,
        actorName: req.user?.name,
        actorEmail: req.user?.email,
        actorRole: req.user?.role || "CUSTOMER",
        details: "User logged out successfully and revoked tokens",
        req
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public getMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await authService.getProfile(req.user!.userId);
      return res.json({
        success: true,
        data: { user }
      });
    } catch (error) {
      next(error);
    }
  };

  public updateMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const updatedUser = await authService.updateProfile(req.user!.userId, req.body);
      auditEntryLogService.recordAuthEvent({
        activity: "PROFILE_UPDATE",
        status: "SUCCESS",
        actorId: req.user?.userId,
        actorEmail: req.user?.email,
        actorRole: req.user?.role || "CUSTOMER",
        details: `Profile updated for ${req.user?.email}`,
        req
      });
      return res.json({
        success: true,
        message: "Profile updated successfully",
        data: { user: updatedUser }
      });
    } catch (error) {
      next(error);
    }
  };

  public forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.body.identifier || req.body.email || req.body.mobile || "");
      const result = await authService.requestPasswordReset(identifier);
      auditEntryLogService.recordAuthEvent({
        activity: "PASSWORD_RESET_REQUEST",
        status: "SUCCESS",
        actorEmail: identifier,
        details: `Password reset requested for identifier: ${identifier}`,
        req
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public resetPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token, newPassword, confirmPassword, identifier } = req.body;
      const result = await authService.resetPassword(token, newPassword, identifier, confirmPassword);
      auditEntryLogService.recordAuthEvent({
        activity: "PASSWORD_RESET_SUCCESS",
        status: "SUCCESS",
        actorEmail: identifier,
        details: `Password reset completed successfully for identifier: ${identifier || "token-holder"}`,
        req
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public sendOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const identifier = String(req.body.identifier || req.body.email || req.body.mobile || "");
      const type = String(req.body.type || "VERIFY_ACCOUNT");
      const result = await authService.sendOtp(identifier, type, {
        email: req.body.email,
        mobile: req.body.mobile,
        name: req.body.name
      });
      auditEntryLogService.recordAuthEvent({
        activity: "OTP_DISPATCHED",
        status: "SUCCESS",
        actorEmail: identifier,
        details: `4-Digit OTP dispatched for ${type} to identifier: ${identifier}`,
        req
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public verifyOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { identifier, otp, challengeToken } = req.body;
      const result = await authService.verifyOtp(identifier, otp, challengeToken);
      auditEntryLogService.recordAuthEvent({
        activity: "OTP_VERIFIED",
        status: "SUCCESS",
        actorEmail: identifier,
        details: `4-Digit OTP verified successfully for identifier: ${identifier}`,
        req
      });
      return res.json(result);
    } catch (error) {
      next(error);
    }
  };

  public verifyAdminOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const challengeToken = String(req.body?.challengeToken || "");
      const otp = String(req.body?.otp || "").trim();
      const result = await authService.verifyAdminOtpChallenge(challengeToken, otp);
      this.setSessionCookies(res, result.tokens);
      auditEntryLogService.recordAuthEvent({
        activity: "SUPER_ADMIN_LOGIN_VERIFIED",
        status: "SUCCESS",
        actorId: result.user.id,
        actorName: result.user.name,
        actorEmail: result.user.email,
        actorRole: result.user.role,
        details: `Super Admin OTP verified successfully for ${result.user.email}`,
        req
      });
      return res.json({
        success: true,
        message: "Super Admin OTP verified",
        token: result.tokens.accessToken,
        data: { user: result.user, tokens: result.tokens }
      });
    } catch (error) {
      next(error);
    }
  };

  public resendAdminOtp = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const challengeToken = String(req.body?.challengeToken || "");
      const result = await authService.resendAdminOtpChallenge(challengeToken);
      return res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  };
}

export const authController = new AuthController();
