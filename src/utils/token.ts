import jwt from "jsonwebtoken";
import { ACCESS_TOKEN_SECRET, REFRESH_TOKEN_SECRET } from "../configs/env.js";
import { randomUUID } from "node:crypto";

export const ACCESS_TOKEN_TTL = 60 * 60;
export const REFRESH_TOKEN_TTL = 7 * 24 * 60 * 60;

export const generateSessionId = () => {
  return `auth:session:${randomUUID()}`;
};

export const generateAccessToken = (userId: string, sessionId: string) => {
  return jwt.sign(
    { userId, sessionId, tokenType: "access" },
    ACCESS_TOKEN_SECRET,
    { algorithm: "HS256", expiresIn: ACCESS_TOKEN_TTL },
  );
};

export const generateRefreshToken = (userId: string, sessionId: string) => {
  return jwt.sign(
    { userId, sessionId, tokenType: "refresh" },
    REFRESH_TOKEN_SECRET,
    { algorithm: "HS256", expiresIn: REFRESH_TOKEN_TTL },
  );
};
