import type { NextFunction, Request as ExpressReqest, Response } from "express";
import { ACCESS_TOKEN_SECRET } from "../configs/env.js";
import { redis } from "../configs/redis.js";
import jwt from "jsonwebtoken";

interface Request extends ExpressReqest {
  userId?: string;
}

export const authUser = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const accessToken = req.cookies?.accessToken;
    if (!accessToken) {
      return res.status(401).json({
        message: "Please Login or Signup to access this content.",
      });
    }

    const decoded = jwt.verify(accessToken, ACCESS_TOKEN_SECRET, {
      algorithms: ["HS256"],
    });
    if (
      typeof decoded === "string" ||
      decoded.tokenType !== "access" ||
      typeof decoded.userId !== "string" ||
      typeof decoded.sessionId !== "string" ||
      !decoded.sessionId.startsWith("auth:session:")
    ) {
      return res.status(401).json({
        message: "Please Login or Signup to access this content.",
      });
    }

    const sessionExists = await redis.exists(decoded.sessionId);
    if (!sessionExists) {
      return res.status(401).json({
        message: "Session expired. Please Login again.",
      });
    }
    req.userId = decoded.userId;

    next();
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) {
      console.error("Authentication session validation error:", error);
      return res.status(503).json({
        message: "Authentication is temporarily unavailable.",
      });
    }
    return res.status(401).json({
      message: "Please Login or Signup to access this content.",
    });
  }
};
