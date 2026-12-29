import express from "express";
import {
  authMe,
  forgotPassword,
  login,
  logout,
  refreshAccessToken,
  sendOtp,
  signup,
} from "../controllers/auth.controllers.js";
import { validateSchema } from "../middlewares/validation.middleware.js";
import {
  forgotPasswordSchema,
  loginSchema,
  sendOtpSchema,
  signupSchema,
} from "../utils/validations/auth.validations.js";
import { uploadAvatar } from "../middlewares/upload.middlewares.js";
import { authUser } from "../middlewares/auth-user.middlewares.js";

const router = express.Router();

router.post("/send-otp", validateSchema(sendOtpSchema), sendOtp);
router.post("/signup", uploadAvatar, validateSchema(signupSchema), signup);
router.post("/login", validateSchema(loginSchema), login);
router.post("/refresh-token", refreshAccessToken);
router.get("/logout", logout);
router.get("/auth-user", authUser, authMe);
router.post(
  "/forgot-password",
  validateSchema(forgotPasswordSchema),
  forgotPassword,
);

export default router;
