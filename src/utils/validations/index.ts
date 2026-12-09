import { z } from "zod";

// Checks if a value is a valid UUID using zod's uuid schema
export const isValidUUID = (value: unknown): boolean => {
  return z.uuid().safeParse(value).success;
};
