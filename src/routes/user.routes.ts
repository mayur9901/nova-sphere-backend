import express from "express";
import {
  changePassword,
  deleteProfile,
  deleteProfileAvatar,
  updateProfile,
} from "../controllers/user.controllers.js";
import { authUser } from "../middlewares/auth-user.middlewares.js";
import { validateSchema } from "../middlewares/validation.middleware.js";
import {
  editProfileValidationSchema,
  changePasswordValidationSchema,
} from "../utils/validations/profile.validations.js";
import { uploadAvatar } from "../middlewares/upload.middlewares.js";

const router = express.Router();

router.patch(
  "/update-profile",
  uploadAvatar,
  validateSchema(editProfileValidationSchema),
  authUser,
  updateProfile,
);
router.delete("/delete-profile-avatar", authUser, deleteProfileAvatar);
router.patch(
  "/change-password",
  validateSchema(changePasswordValidationSchema),
  authUser,
  changePassword,
);
router.delete("/delete-profile", authUser, deleteProfile);

export default router;
