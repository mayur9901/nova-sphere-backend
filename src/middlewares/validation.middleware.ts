import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";

export const validateSchema = (schema: ZodType) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    const result = await schema.safeParseAsync(req.body);

    if (!result.success) {
      console.error(result.error);
      return res.status(400).json({
        message: "Validation failed",
      });
    }

    req.body = result.data;
    next();
  };
};
