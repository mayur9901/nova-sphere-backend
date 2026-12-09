import express from "express";
import { authUser } from "../middlewares/auth-user.middlewares.js";
import {
  addNewMessageRead,
  getChats,
  getPrivateChatInfo,
  getPrivateChatInfoByChatId,
  searchUser,
  sendMessage,
} from "../controllers/chat.controllers.js";
import { validateSchema } from "../middlewares/validation.middleware.js";
import { messageValidationSchema } from "../utils/validations/chat.validations.js";

const router = express.Router();

router.get("/search", authUser, searchUser);
router.post(
  "/get-private-chat",
  authUser,
  getPrivateChatInfo,
);
router.post("/get-private-chat-by-id", authUser, getPrivateChatInfoByChatId);
router.post(
  "/send-message",
  authUser,
  validateSchema(messageValidationSchema),
  sendMessage,
);
router.get("/get-chats", authUser, getChats);
router.post("/add-new-message-read", authUser, addNewMessageRead);

export default router;
