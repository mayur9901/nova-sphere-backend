// dependencies
import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

// custom modules
import { prismaPg } from "../db/pg.db.js";
import { JWT_SECRET } from "../configs/env.js";
import {
  deleteCloudinaryAvatar,
  uploadCloudinaryAvatar,
} from "../services/cloudinary/avatar.js";
import { generateOTP, sendOtpEmail, verifyOTP } from "../utils/otp.js";
import { redis } from "../configs/redis.js";

// JWT Secret
const jwtSecret = JWT_SECRET as string;

// redis otp key
const getOtpKey = (email: string) => {
  const key = `email-otp:${email}`;
  return key;
};

const getOtpAttemptsKey = (email: string) => {
  const key = `email-otp-attempts:${email}`;
  return key;
};

// send otp
export const sendOtp = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;

    // check user exist
    const isUserExist = await prismaPg.user.findUnique({
      where: {
        email,
      },
    });

    if (isUserExist) {
      return res.status(400).json({
        message: "User with this email already exists.",
      });
    }

    // store otp in redis
    const otpKey = getOtpKey(email);
    const otpAttemptsKey = getOtpAttemptsKey(email);
    const maxAttempts = 5;

    const otp = generateOTP();
    const redisResult = await redis.set(otpKey, otp, { EX: 60, NX: true });
    if (redisResult !== "OK") {
      const remainingTime = await redis.ttl(otpKey);
      return res.status(429).json({
        message: `OTP already sent. Try after ${remainingTime} seconds`,
      });
    }
    await redis.set(otpAttemptsKey, maxAttempts, { EX: 60 });

    await sendOtpEmail(email, otp); // send otp email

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
    const isOtpVerified = verifyOTP(otp, storedOTP as string);

    if (!storedOTP) {
      return res.status(400).json({
        message: "OTP is expired.",
      });
    }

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

    // generate access token
    const accessToken = jwt.sign({ userId: userResponseData.id }, jwtSecret, {
      expiresIn: "1h",
    });

    // send response
    return res
      .status(201)
      .cookie("accessToken", accessToken, {
        httpOnly: true,
        sameSite: "strict",
        maxAge: 60 * 60 * 1000,
        secure: true,
      })
      .json({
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
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required while login.",
      });
    }

    const user = await prismaPg.user.findUnique({
      where: { email },
    });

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

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(400).json({
        message: "Invalid login credentials.",
      });
    }

    const accessToken = jwt.sign({ userId: user.id }, jwtSecret, {
      expiresIn: "1h",
    });

    return res
      .status(200)
      .cookie("accessToken", accessToken, {
        httpOnly: true,
        sameSite: "strict",
        maxAge: 60 * 60 * 1000,
        secure: true,
      })
      .json({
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

// logout
export const logout = async (_: Request, res: Response) => {
  try {
    return res.status(200).clearCookie("accessToken").json({
      message: "You are logged out successfully",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error occured while logout",
    });
  }
};
