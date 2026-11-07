import { NextFunction, Request, Response } from "express";
import { JWT_SECRET } from "../configs/env.js";
import jwt from "jsonwebtoken";

export const authUser = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const accessToken = req.cookies.accessToken;
    if (!accessToken) {
      return res.status(401).json({
        message: "Please Login or Signup to access this content.",
      });
    }
    jwt.verify(accessToken, JWT_SECRET as string);
    next();
  } catch (error) {
    console.error(error);
    return res.status(401).json({
      message: "Please Login or Signup to access this content.",
    });
  }
};
