import express from "express";
import { authUser } from "../middlewares/auth-user.middlewares.js";
import {
  addNewMessageRead,
  createGroup,
  deleteMessage,
  deleteMessageFile,
  getChats,
  getPrivateChatInfo,
  getChatInfoByChatId,
  searchUser,
  sendMessage,
  clearChat,
  deleteGroup,
  changeGroupMemberRole,
  addMemberInGroup,
  leaveGroup,
  removeGroupMember,
  editGroupInfo,
} from "../controllers/chat.controllers.js";
import { validateSchema } from "../middlewares/validation.middleware.js";
import {
  editGroupInfoValidationSchema,
  messageValidationSchema,
} from "../utils/validations/chat.validations.js";
import { uploadMessageFiles } from "../middlewares/upload-message-files.middlewar.js";
import { uploadAvatar } from "../middlewares/upload.middlewares.js";

const router = express.Router();

router.get("/search", authUser, searchUser);
router.post("/get-private-chat", authUser, getPrivateChatInfo);
router.post("/get-private-chat-by-id", authUser, getChatInfoByChatId);
router.post(
  "/send-message",
  uploadMessageFiles,
  authUser,
  validateSchema(messageValidationSchema),
  sendMessage,
);
router.get("/get-chats", authUser, getChats);
router.post("/add-new-message-read", authUser, addNewMessageRead);
router.delete("/delete-message", authUser, deleteMessage);
router.delete("/delete-message-file", authUser, deleteMessageFile);
router.post("/create-group", uploadAvatar, authUser, createGroup);
router.delete("/clear-chat", authUser, clearChat);
router.delete("/delete-group", authUser, deleteGroup);
router.patch("/change-group-member-role", authUser, changeGroupMemberRole);
router.post("/add-member-in-group", authUser, addMemberInGroup);
router.post("/leave-group", authUser, leaveGroup);
router.post("/remove-group-member", authUser, removeGroupMember);
router.patch(
  "/edit-group-info",
  uploadAvatar,
  validateSchema(editGroupInfoValidationSchema),
  authUser,
  editGroupInfo,
);

export default router;
