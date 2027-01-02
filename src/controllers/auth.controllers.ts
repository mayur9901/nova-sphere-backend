// dependencies
import bcrypt from "bcryptjs";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";

// custom modules
import { prismaPg } from "../db/pg.db.js";
import { NODE_ENV, REFRESH_TOKEN_SECRET } from "../configs/env.js";
import {
  deleteCloudinaryAvatar,
  uploadCloudinaryAvatar,
} from "../services/cloudinary/avatar.js";
import { generateOTP, sendOtpEmail, verifyOTP } from "../utils/otp.js";
import { redis } from "../configs/redis.js";
import {
  ACCESS_TOKEN_TTL,
  generateAccessToken,
  generateRefreshToken,
  generateSessionId,
  REFRESH_TOKEN_TTL,
} from "../utils/token.js";
import type { SendOtpInput } from "../utils/validations/auth.validations.js";

const isProduction = NODE_ENV === "production";

// Cookie options
const authCookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: isProduction ? "none" : "lax",
  secure: isProduction,
  path: "/",
};

// Generate access and refresh token
const createAuthSession = async (userId: string) => {
  const sessionId = generateSessionId();
  const accessToken = generateAccessToken(userId, sessionId);
  const refreshToken = generateRefreshToken(userId, sessionId);

  await redis.set(sessionId, refreshToken, { EX: REFRESH_TOKEN_TTL });
  return { accessToken, refreshToken };
};

// Set access and refresh token in cookies in respone
const setAuthCookies = (
  res: Response,
  accessToken: string,
  refreshToken: string,
) =>
  res
    .cookie("accessToken", accessToken, {
      ...authCookieOptions,
      maxAge: ACCESS_TOKEN_TTL * 1000,
    })
    .cookie("refreshToken", refreshToken, {
      ...authCookieOptions,
      maxAge: REFRESH_TOKEN_TTL * 1000,
    })
    .cookie("authorized", "true", {
      ...authCookieOptions,
      httpOnly: false,
      maxAge: REFRESH_TOKEN_TTL * 1000,
    });

// Clear access and refresh token cookies
const clearAuthCookies = (res: Response) =>
  res
    .clearCookie("accessToken", authCookieOptions)
    .clearCookie("refreshToken", authCookieOptions)
    .clearCookie("authorized", { ...authCookieOptions, httpOnly: false });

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

type OtpPurpose = SendOtpInput["purpose"];

const getOtpKey = (email: string, purpose: OtpPurpose = "signup") =>
  purpose === "signup"
    ? `email-otp:${email}`
    : `email-otp:password-reset:${email}`;

const getOtpAttemptsKey = (email: string, purpose: OtpPurpose = "signup") =>
  purpose === "signup"
    ? `email-otp-attempts:${email}`
    : `email-otp-attempts:password-reset:${email}`;

// send otp
export const sendOtp = async (req: Request, res: Response) => {
  try {
    const { email, purpose } = req.body as SendOtpInput;

    const user = await prismaPg.user.findUnique({
      where: {
        email,
      },
      select: {
        password: true,
      },
    });

    if (purpose === "signup" && user) {
      return res.status(400).json({
        message: "User with this email already exists.",
      });
    }

    if (purpose === "password-reset" && !user?.password) {
      return res.status(400).json({ message: "Cannot change password." });
    }

    // store otp in redis
    const otpKey = getOtpKey(email, purpose);
    const otpAttemptsKey = getOtpAttemptsKey(email, purpose);
    const maxAttempts = 5;

    const otp = generateOTP();
    const redisResult = await redis.set(otpKey, otp, { EX: 60, NX: true });
    if (redisResult !== "OK") {
      const remainingTime = await redis.ttl(otpKey);
      return res.status(429).json({
        message: `OTP already sent. Try after ${remainingTime} seconds`,
      });
    }

    try {
      await redis.set(otpAttemptsKey, maxAttempts, { EX: 60 });
      await sendOtpEmail(email, otp);
    } catch (error) {
      await redis.eval(
        `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1], KEYS[2])
        end

        return 0
        `,
        {
          keys: [otpKey, otpAttemptsKey],
          arguments: [otp],
        },
      );
      throw error;
    }

    return res.status(200).json({
      message: "OTP sent successfully. It is valid for 1 minute.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Unable to send OTP. Please try again later.",
    });
  }
};

// signup controller
export const signup = async (req: Request, res: Response) => {
  try {
    // Get form data
    const { name, username, email, password, otp } = req.body;
    const avatarFile = req.file;
    const avatar = {
      url: "",
      publicId: "",
    };

    // check user exist
    const isUserExist = await prismaPg.user.findFirst({
      where: {
        OR: [{ username }, { email }],
      },
    });

    if (isUserExist) {
      return res.status(400).json({
        message: "User with this username or email already exists.",
      });
    }

    // verify otp
    const otpKey = getOtpKey(email);
    const storedOTP = await redis.get(otpKey);
    const otpAttemptsKey = getOtpAttemptsKey(email);

    if (!storedOTP) {
      return res.status(400).json({
        message: "OTP is expired.",
      });
    }

    const isOtpVerified = verifyOTP(otp, storedOTP);
    const otpAttempts = await redis.get(otpAttemptsKey);
    if (!isOtpVerified) {
      if (Number(otpAttempts)) {
        await redis.set(otpAttemptsKey, Number(otpAttempts) - 1, {
          KEEPTTL: true,
        });
        return res.status(400).json({
          message: `Invalid OTP, You have ${Number(otpAttempts) - 1} attempts remaining.`,
        });
      }
      const remainingTime = await redis.ttl(otpAttemptsKey);
      return res.status(400).json({
        message: `Invalid OTP, Resend OTP after ${remainingTime} seconds.`,
      });
    }

    // delete otp from redis after verification
    await redis.eval(
      `
      if redis.call("GET", KEYS[1]) == ARGV[1] then
        return redis.call("DEL", KEYS[1], KEYS[2])
      end

      return 0
      `,
      {
        keys: [otpKey, otpAttemptsKey],
        arguments: [storedOTP],
      },
    );

    const hashedPassword = await bcrypt.hash(password, 10); // hashed password

    // upload avatar to cloudinary
    if (avatarFile) {
      const uploadedImage = await uploadCloudinaryAvatar(avatarFile.buffer);
      avatar.url = uploadedImage.secure_url;
      avatar.publicId = uploadedImage.public_id;
    }

    // store user in postgres
    let userResponseData = {
      id: "",
      name: "",
      username: "",
      avatarUrl: "",
      email: "",
    };
    try {
      const newUser = await prismaPg.user.create({
        data: {
          name,
          username,
          avatarUrl: avatar.url,
          avatarPublicId: avatar.publicId,
          email,
          password: hashedPassword,
        },
      });

      userResponseData = {
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        avatarUrl: newUser.avatarUrl || "",
        email: newUser.email,
      };
    } catch (error) {
      console.error(error);
      await deleteCloudinaryAvatar(avatar.publicId);
      throw error;
    }

    // Create access and refresh token
    const { accessToken, refreshToken } = await createAuthSession(
      userResponseData.id,
    );

    // send response
    return setAuthCookies(res.status(201), accessToken, refreshToken).json({
      message: "You are Signed Up successfully",
      user: userResponseData,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error occured while signup.",
    });
  }
};

// login controller
export const login = async (req: Request, res: Response) => {
  try {
    // Get form data
    const { email, password } = req.body;

    // Find user by email
    const user = await prismaPg.user.findUnique({
      where: { email },
    });

    // Check login credentials
    if (!user) {
      return res.status(400).json({
        message: "Invalid login credentials",
      });
    }

    if (!user.password) {
      return res.status(400).json({
        message: "Invalid login credentials.",
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(400).json({
        message: "Invalid login credentials.",
      });
    }

    // Create access and refresh token
    const { accessToken, refreshToken } = await createAuthSession(user.id);

    // Send response
    return setAuthCookies(res.status(200), accessToken, refreshToken).json({
      message: "You are Logged In successfully",
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error occured while login",
    });
  }
};

// auth me
export const authMe = (_: Request, res: Response) => {
  try {
    return res.status(200).json({
      success: true,
    });
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Please Login or Signup to access this page.",
    });
  }
};

// refresh access token
export const refreshAccessToken = async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken) {
      return clearAuthCookies(res.status(401)).json({
        message: "Please Login or Signup.",
      });
    }

    // Verify refresh token
    const claims = verifySessionToken(
      refreshToken,
      REFRESH_TOKEN_SECRET,
      "refresh",
    );
    if (!claims) {
      return clearAuthCookies(res.status(401)).json({
        message: "Invalid refresh token. Please Login or Signup.",
      });
    }

    const storedRefreshToken = await redis.get(claims.sessionId);
    if (!storedRefreshToken || storedRefreshToken !== refreshToken) {
      return clearAuthCookies(res.status(401)).json({
        message: "Session expired. Please login again.",
      });
    }

    // Check user id existence
    const user = await prismaPg.user.findUnique({
      where: { id: claims.userId },
      select: { id: true },
    });
    if (!user) {
      await redis.eval(
        `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        end
        return 0
        `,
        { keys: [claims.sessionId], arguments: [refreshToken] },
      );
      return clearAuthCookies(res.status(401)).json({
        message: "Invalid refresh token. Please Login again.",
      });
    }

    // Create new access and refresh token
    const newSessionId = generateSessionId();
    const newAccessToken = generateAccessToken(user.id, newSessionId);
    const newRefreshToken = generateRefreshToken(user.id, newSessionId);

    // Atomically move the session to a new key so concurrent/replayed requests cannot reuse it.
    const rotated = await redis.eval(
      `
      if redis.call("GET", KEYS[1]) == ARGV[1] then
        if redis.call("EXISTS", KEYS[2]) == 1 then
          return 0
        end
        redis.call("SET", KEYS[2], ARGV[2], "EX", ARGV[3])
        redis.call("DEL", KEYS[1])
        return 1
      end
      return 0
      `,
      {
        keys: [claims.sessionId, newSessionId],
        arguments: [refreshToken, newRefreshToken, String(REFRESH_TOKEN_TTL)],
      },
    );
    if (rotated !== 1) {
      return clearAuthCookies(res.status(401)).json({
        message: "Refresh token has already been used. Please login again.",
      });
    }

    return setAuthCookies(
      res.status(200),
      newAccessToken,
      newRefreshToken,
    ).json({
      message: "Token refreshed successfully",
    });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return clearAuthCookies(res.status(401)).json({
        message: "Invalid or expired refresh token. Please login again.",
      });
    }
    console.error("Refresh token error:", error);
    return res.status(500).json({
      message: "Unable refresh token.",
    });
  }
};

// logout
export const logout = async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    const sessionId = verifySessionToken(
      refreshToken,
      REFRESH_TOKEN_SECRET,
      "refresh",
    )?.sessionId;

    if (sessionId) {
      await redis.del(sessionId);
    }

    return clearAuthCookies(res.status(200)).json({
      message: "You are logged out successfully",
    });
  } catch (error) {
    console.error(error);
    return clearAuthCookies(res.status(500)).json({
      message: "An error occured while logout",
    });
  }
};

// forgot password
export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const { email, newPassword, otp } = req.body;

    const otpKey = getOtpKey(email, "password-reset");
    const storedOTP = await redis.get(otpKey);
    if (!storedOTP) {
      return res.status(400).json({
        message: "OTP is invalid or expired. Request a new OTP.",
      });
    }

    const otpAttemptsKey = getOtpAttemptsKey(email, "password-reset");
    if (!verifyOTP(otp, storedOTP)) {
      const remainingAttempts = Number(
        await redis.eval(
          `
          if redis.call("GET", KEYS[1]) ~= ARGV[1] then
            return -1
          end

          local attempts = tonumber(redis.call("GET", KEYS[2]))
          if not attempts or attempts <= 0 then
            return 0
          end

          return redis.call("DECR", KEYS[2])
          `,
          {
            keys: [otpKey, otpAttemptsKey],
            arguments: [storedOTP],
          },
        ),
      );

      if (remainingAttempts < 0) {
        return res.status(400).json({
          message: "OTP is invalid or expired. Request a new OTP.",
        });
      }

      if (remainingAttempts === 0) {
        return res.status(400).json({
          message: "OTP attempts exceeded. Request a new OTP.",
        });
      }

      return res.status(400).json({
        message: `Invalid OTP. You have ${remainingAttempts} attempts remaining.`,
      });
    }

    const user = await prismaPg.user.findUnique({
      where: { email },
      select: { id: true, password: true },
    });

    if (!user?.password) {
      return res.status(400).json({
        message: "OTP is invalid or expired. Request a new OTP.",
      });
    }

    if (await bcrypt.compare(newPassword, user.password)) {
      return res.status(400).json({
        message: "New password cannot be the same as the current password.",
      });
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    const otpConsumed = Number(
      await redis.eval(
        `
        if redis.call("GET", KEYS[1]) ~= ARGV[1] then
          return 0
        end

        local attempts = tonumber(redis.call("GET", KEYS[2]))
        if not attempts or attempts <= 0 then
          return -1
        end

        redis.call("DEL", KEYS[1], KEYS[2])
        return 1
        `,
        {
          keys: [otpKey, otpAttemptsKey],
          arguments: [storedOTP],
        },
      ),
    );

    if (otpConsumed < 0) {
      return res.status(400).json({
        message: "OTP attempts exceeded. Request a new OTP.",
      });
    }

    if (otpConsumed !== 1) {
      return res.status(400).json({
        message: "OTP is invalid, expired, or has already been used.",
      });
    }

    await prismaPg.user.update({
      where: { id: user.id },
      data: {
        password: hashedNewPassword,
      },
    });

    return res.status(200).json({
      message: "Password reset successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while forgot password.",
    });
  }
};
