import { CookieOptions, Request as ExpressReqest, Response } from "express";
import { prismaPg } from "../db/pg.db.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  deleteCloudinaryAvatar,
  uploadCloudinaryAvatar,
} from "../services/cloudinary/avatar.js";
import { NODE_ENV, REFRESH_TOKEN_SECRET } from "../configs/env.js";
import { redis } from "../configs/redis.js";

interface Request extends ExpressReqest {
  userId?: string;
}

const isProduction = NODE_ENV === "production";

// Cookie options
const authCookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: isProduction ? "none" : "lax",
  secure: isProduction,
};

// Returns decoded jwt tokens
const verifySessionToken = (
  token: string,
  secret: string,
  tokenType: "access" | "refresh",
) => {
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (
    typeof decoded === "string" ||
    decoded.tokenType !== tokenType ||
    typeof decoded.userId !== "string" ||
    typeof decoded.sessionId !== "string" ||
    !decoded.sessionId.startsWith("auth:session:")
  ) {
    return null;
  }
  return {
    userId: decoded.userId,
    sessionId: decoded.sessionId,
  };
};

// Clear access and refresh token cookies
const clearAuthCookies = (res: Response) =>
  res
    .clearCookie("accessToken", authCookieOptions)
    .clearCookie("refreshToken", authCookieOptions)
    .clearCookie("authorized", { ...authCookieOptions, httpOnly: false });

// update profile
export const updateProfile = async (req: Request, res: Response) => {
  try {
    const { name, username } = req.body;
    const userId = req.userId;
    const avatarFile = req.file;

    if (!userId) {
      return res.status(400).json({
        message: "User id is required to update profile.",
      });
    }

    // Check user exist
    const user = await prismaPg.user.findUnique({
      where: {
        id: userId,
      },
    });

    // Assign default avatat information
    const avatar = {
      url: user?.avatarUrl,
      publicId: user?.avatarPublicId,
    };

    if (!user) {
      return res.status(400).json({
        message: "User with this user id not found.",
      });
    }

    // Check username existence
    if (username !== user.username) {
      const isUsernameExist = await prismaPg.user.findUnique({
        where: {
          username,
        },
      });

      if (isUsernameExist) {
        return res.status(400).json({
          message: "User with this username already exist.",
        });
      }
    }

    // upload avatar to cloudinary
    if (avatarFile) {
      const newAvatar = await uploadCloudinaryAvatar(avatarFile.buffer);
      if (user.avatarPublicId) {
        await deleteCloudinaryAvatar(user.avatarPublicId);
      }
      avatar.publicId = newAvatar.public_id;
      avatar.url = newAvatar.url;
    }

    let userResponseData = {
      id: userId,
      name: user.name,
      username: user.username,
      avatarUrl: avatar.url,
      email: user.email,
    };

    // Update profile
    try {
      const updatedUser = await prismaPg.user.update({
        where: { id: userId },
        data: {
          name,
          username,
          avatarPublicId: avatar.publicId,
          avatarUrl: avatar.url,
        },
      });

      userResponseData = {
        id: updatedUser.id,
        name: updatedUser.name,
        username: updatedUser.username,
        avatarUrl: updatedUser.avatarUrl,
        email: updatedUser.email,
      };
    } catch (error) {
      console.error(error);
      if (avatarFile) {
        await deleteCloudinaryAvatar(avatar.publicId!);
      }
      throw error;
    }

    return res.status(200).json({
      message: "Profile updated successfully.",
      user: userResponseData,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while edit profile.",
    });
  }
};

// delete profile avatar
export const deleteProfileAvatar = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(400).json({
        message: "User id is required to delete avatar.",
      });
    }

    // Check user exist
    const user = await prismaPg.user.findUnique({
      where: {
        id: userId,
      },
    });

    if (!user) {
      return res.status(400).json({
        message: "User with this user id not exist.",
      });
    }

    // Delete avatar from cloudinary
    if (!user.avatarPublicId) {
      throw new Error("Aavatar not exist.");
    }

    await deleteCloudinaryAvatar(user.avatarPublicId);

    const updatedUser = await prismaPg.user.update({
      where: { id: userId },
      data: {
        avatarPublicId: null,
        avatarUrl: null,
      },
    });

    return res.status(200).json({
      message: "Avatar deleted successfully.",
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        username: updatedUser.username,
        avatarUrl: updatedUser.avatarUrl,
        email: updatedUser.email,
      },
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      message: "An error accured while delete avatar.",
    });
  }
};

// change password
export const changePassword = async (req: Request, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.userId;
    if (!userId) {
      return res.status(400).json({
        message: "User Id is required to change password.",
      });
    }

    // Check user exist
    const user = await prismaPg.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return res.status(400).json({
        message: "User with this user id not found.",
      });
    }

    if (!user.password) {
      return res.status(400).json({
        message: "Cannot change password.",
      });
    }

    // Verify current password with stored password
    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );

    if (!isPasswordValid) {
      return res.status(400).json({
        message: "Invalid current password.",
      });
    }

    const hasedNewPassword = await bcrypt.hash(newPassword, 10); // hased new password

    // Change password
    await prismaPg.user.update({
      where: { id: userId },
      data: {
        password: hasedNewPassword,
      },
    });

    return res.status(200).json({
      message: "Password changed successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while changing password.",
    });
  }
};

// delete profile
export const deleteProfile = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const refreshToken = req.cookies?.refreshToken;
    if (!userId) {
      return res.status(400).json({
        message: "User id is required to delete account.",
      });
    }

    const sessionId = verifySessionToken(
      refreshToken,
      REFRESH_TOKEN_SECRET,
      "refresh",
    )?.sessionId;

    if (sessionId) {
      await redis.del(sessionId);
    }

    try {
      await prismaPg.user.delete({
        where: {
          id: userId,
        },
      });
    } catch (error) {
      console.error(error);
      return clearAuthCookies(res.status(500)).json({
        message: "An error accured while delete profile.",
      });
    }

    return clearAuthCookies(res.status(200)).json({
      message: "Accound deleted successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while delete profile.",
    });
  }
};
