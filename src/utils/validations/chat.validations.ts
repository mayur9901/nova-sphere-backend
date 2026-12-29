import { z } from "zod";

export const messageValidationSchema = z.object({
  content: z.string().trim().optional(),
  chatId: z.string(),
});

export const createGroupValidationSchema = z.object({
  groupName: z.string().trim().min(1).max(50),
  groupMembers: z.array(z.uuid()).min(1),
});

export const editGroupInfoValidationSchema = z.object({
  groupName: z.string().trim().min(1).max(50),
  chatId: z.uuid(),
});
