import React, { useState, useContext } from "react";
import { Container, TextField, Button, Typography, Paper, Alert, Box } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import api from "../services/api";
import { AuthContext } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";
import { GlassyOtpVerification } from "../components/GlassyOtpVerification";

export default function Register() {
  const { signInWithGoogle, login } = useContext(AuthContext);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [challengeToken, setChallengeToken] = useState("");
  const [otpDevCode, setOtpDevCode] = useState("");
  const navigate = useNavigate();

  const validatePassword = (pass: string) => {
    return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(pass || "");
  };

  const handleRegister = async () => {
    try {
      setError("");
      setSuccess("");

      if (!name.trim()) {
        setError("Full name is required.");
        return;
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError("Please provide a valid email address.");
        return;
      }
      const cleanMobile = mobile.replace(/[\s\-()]/g, "");
      if (!cleanMobile || !/^\+?[1-9]\d{7,14}$/.test(cleanMobile)) {
        setError("Please provide a valid mobile number (e.g. 9876543210 or +919876543210).");
        return;
      }
      if (!validatePassword(password)) {
        setError("Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }

      setLoading(true);
      const emailLower = email.trim().toLowerCase();
      const initRes = await api.post("/auth/signup/initiate", {
        name: name.trim(),
        email: emailLower,
        mobile: cleanMobile,
        password,
        confirmPassword
      }, { timeout: 45000 });

      setChallengeToken(initRes.data?.challengeToken || "");
      setOtpDevCode(initRes.data?.code || initRes.data?.devCode || "");
      setSuccess(initRes.data?.message || `Verification OTP sent to ${initRes.data?.destination || emailLower}.`);
      setOtpStep(true);
    } catch (err: any) {
      console.error(err);
      setError(
        err.response?.data?.error?.message ||
        err.response?.data?.message ||
        (err.message === "Network Error" ? "Unable to reach CineVenue server. Please check your connection." : err.message) ||
        "Registration initiation failed"
      );
    } finally {
      setLoading(false);
    }
  };

  const completeVerifiedRegistration = async (otpVerificationToken?: string) => {
    try {
      setLoading(true);
      setError("");
      const cleanMobile = mobile.replace(/[\s\-()]/g, "");
      const res = await api.post("/auth/register", {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        mobile: cleanMobile || undefined,
        password,
        confirmPassword,
        otpVerificationToken
      }, { timeout: 45000 });

      const token = res.data?.token || res.data?.data?.tokens?.accessToken;
      const refreshToken = res.data?.data?.tokens?.refreshToken;
      if (token) {
        localStorage.setItem("cine_access_token", token);
        localStorage.setItem("cine_auth_token", token);
      }
      if (refreshToken) {
        localStorage.setItem("cine_refresh_token", refreshToken);
      }
      if (res.data?.data?.user && login) {
        login(res.data.data.user, token);
      }

      setSuccess("Account verified and created successfully! Redirecting...");
      setTimeout(() => {
        navigate("/");
      }, 900);
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error?.message || err.response?.data?.message || "Registration failed");
      setOtpStep(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Container sx={{ mt: 15, mb: 8, maxWidth: "480px !important" }}>
      <Box sx={{ mb: 2, display: "flex", justifyContent: "flex-start" }}>
        <Button
          startIcon={<ArrowBackIcon />}
          onClick={() => navigate(-1)}
          sx={{
            backgroundColor: "var(--cv-btn-secondary-bg)",
            color: "var(--cv-btn-secondary-text)",
            borderColor: "var(--cv-btn-secondary-border)",
            "&:hover": {
              borderColor: "var(--cv-btn-secondary-border)",
              backgroundColor: "var(--cv-btn-secondary-hover)",
            },
          }}
          variant="outlined"
        >
          Back
        </Button>
      </Box>
      <Paper
        sx={{
          p: 4,
          borderRadius: 2,
          backgroundColor: "var(--cv-card)",
          color: "var(--cv-text-primary)",
          border: "1px solid var(--cv-border)",
        }}
      >
        <Typography variant="h4" sx={{ fontWeight: "bold" }} align="center" gutterBottom>
          Create Account
        </Typography>
        <Typography color="text.secondary" align="center" sx={{ mb: 3 }}>
          Join CineVenue and start booking
        </Typography>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}

        {otpStep ? (
          <Box sx={{ mt: 2 }}>
            <GlassyOtpVerification
              embedded={true}
              type="SIGNUP"
              identifier={email.trim().toLowerCase()}
              email={email.trim().toLowerCase()}
              mobile={mobile.replace(/[\s\-()]/g, "")}
              name={name.trim()}
              challengeToken={challengeToken}
              initialDevCode={otpDevCode}
              onSuccess={(data) => completeVerifiedRegistration(data.otpVerificationToken)}
              onCancel={() => {
                setOtpStep(false);
                setError("");
                setSuccess("");
              }}
              title="Verify Account"
              subtitle="Enter the 4-digit code to finish creating your account"
            />
          </Box>
        ) : (
          <>
            <TextField
              fullWidth
              margin="normal"
              label="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <TextField
              fullWidth
              margin="normal"
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <TextField
              fullWidth
              margin="normal"
              label="Mobile Number"
              placeholder="+91 9876543210"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              required
            />
            <TextField
              fullWidth
              margin="normal"
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              helperText="Min 8 characters with uppercase, lowercase, number & symbol"
              required
            />
            <TextField
              fullWidth
              margin="normal"
              label="Confirm Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            <Button
              variant="contained"
              fullWidth
              size="large"
              disabled={loading}
              onClick={handleRegister}
              sx={{
                mt: 3,
                backgroundColor: "var(--cv-btn-primary-bg)",
                color: "var(--cv-btn-primary-text)",
                fontWeight: 800,
                "&:hover": { backgroundColor: "var(--cv-btn-primary-hover)" },
                "&:active": { backgroundColor: "var(--cv-btn-primary-active)" },
                "&.Mui-disabled": {
                  backgroundColor: "var(--cv-btn-disabled-bg)",
                  color: "var(--cv-btn-disabled-text)",
                },
              }}
            >
              {loading ? "Sending Verification OTP..." : "Create Account"}
            </Button>

            <Button
              variant="outlined"
              fullWidth
              size="large"
              onClick={async () => {
                try {
                  setError("");
                  await signInWithGoogle?.();
                } catch (gErr: any) {
                  setError(gErr?.message || "Google Sign-In is unavailable. Please use Email and Password.");
                }
              }}
              sx={{
                mt: 2,
                backgroundColor: "var(--cv-btn-secondary-bg)",
                borderColor: "var(--cv-btn-secondary-border)",
                color: "var(--cv-btn-secondary-text)",
                "&:hover": {
                  borderColor: "var(--cv-btn-secondary-border)",
                  backgroundColor: "var(--cv-btn-secondary-hover)",
                },
              }}
            >
              Continue with Google
            </Button>
          </>
        )}

        <Box sx={{ mt: 3, textAlign: "center" }}>
          <Typography variant="body2" color="text.secondary">
            Already have an account?{" "}
            <Button
              variant="text"
              onClick={() => navigate("/login")}
              sx={{ color: "var(--cv-link-gold)", fontWeight: "bold", textTransform: "none", p: 0, minWidth: "auto" }}
            >
              Sign In
            </Button>
          </Typography>
        </Box>
      </Paper>
    </Container>
  );
}
