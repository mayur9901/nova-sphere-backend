import express from "express";
import { authUser } from "../middlewares/auth-user.middlewares.js";
import {
  addNewMessageRead,
  deleteMessage,
  deleteMessageFile,
  getChats,
  getPrivateChatInfo,
  getPrivateChatInfoByChatId,
  searchUser,
  sendMessage,
} from "../controllers/chat.controllers.js";
import { validateSchema } from "../middlewares/validation.middleware.js";
import { messageValidationSchema } from "../utils/validations/chat.validations.js";
import { uploadMessageFiles } from "../middlewares/upload-message-files.middlewar.js";

const router = express.Router();

router.get("/search", authUser, searchUser);
router.post("/get-private-chat", authUser, getPrivateChatInfo);
router.post("/get-private-chat-by-id", authUser, getPrivateChatInfoByChatId);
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

export default router;
