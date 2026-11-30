import { Request as ExpressReqest, Response } from "express";
import { z } from "zod";
import { prismaPg } from "../db/pg.db.js";
import { getSocketServer } from "../socket.js";

interface Request extends ExpressReqest {
  userId?: string;
}

// search user
export const searchUser = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({
        message: "Please login to search users.",
      });
    }

    const q = String(req.query?.q ?? "").trim();

    if (!q) {
      return res.status(400).json({
        message: "Search query must contain name or username.",
      });
    }

    const users = await prismaPg.user.findMany({
      where: {
        id: { not: userId },
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { username: { contains: q, mode: "insensitive" } },
        ],
      },

      select: {
        id: true,
        name: true,
        username: true,
        avatarUrl: true,
      },

      orderBy: {
        username: "asc",
      },
    });

    return res.status(200).json({
      message: "Users fetched successfully.",
      users,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      message: "user search failed.",
    });
  }
};

// get private chat info by recipientId
export const getPrivateChatInfo = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const recipientId = req.body?.recipientId;

    // check valid id
    if (!userId || !z.uuid().safeParse(userId).success) {
      return res.status(401).json({
        message: "Authenticated user is invalid.",
      });
    }

    if (
      typeof recipientId !== "string" ||
      !z.uuid().safeParse(recipientId).success
    ) {
      return res.status(400).json({
        message: "A valid recipientId is required.",
      });
    }

    // prevent self chat
    if (userId === recipientId) {
      return res.status(400).json({
        message: "You cannot start a private chat with yourself.",
      });
    }

    const users = await prismaPg.user.findMany({
      where: {
        id: { in: [userId, recipientId] },
      },
      select: { id: true, name: true, username: true, avatarUrl: true },
    });
    const recipientUser = users.find((user) => user.id === recipientId);

    const existingUserIds = new Set(users.map(({ id }) => id));
    if (!existingUserIds.has(userId)) {
      return res.status(401).json({
        message: "Authenticated user no longer exists.",
      });
    }
    if (!existingUserIds.has(recipientId)) {
      return res.status(404).json({
        message: "Recipient not found.",
      });
    }

    const storedChat = await prismaPg.chat.findFirst({
      where: {
        type: "private",
        AND: [
          { chatMembers: { some: { userId } } },
          { chatMembers: { some: { userId: recipientId } } },
        ],
      },
    });

    if (storedChat) {
      return res.status(200).json({
        message: "Private chat id sent.",
        chat: storedChat,
        recipientUser,
      });
    }

    const chat = await prismaPg.chat.create({
      data: {
        type: "private",
        chatMembers: {
          create: [
            { user: { connect: { id: userId } } },
            { user: { connect: { id: recipientId } } },
          ],
        },
      },
    });

    return res.status(200).json({
      message: "Private chat id sent.",
      chat,
      recipientUser,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Chat connection failed.",
    });
  }
};

// get private chat info by chatId
export const getPrivateChatInfoByChatId = async (
  req: Request,
  res: Response,
) => {
  try {
    const userId = req.userId;
    const chatId = req.body?.chatId;
    if (!userId || !z.uuid().safeParse(userId).success) {
      return res.status(401).json({
        message: "Authenticated user is invalid.",
      });
    }

    if (typeof chatId !== "string" || !z.uuid().safeParse(chatId).success) {
      return res.status(400).json({
        message: "A valid chatId is required.",
      });
    }

    const chat = await prismaPg.chat.findFirst({
      where: {
        id: chatId,
        type: "private",
        chatMembers: { some: { userId } },
      },
      select: {
        id: true,
        type: true,
        groupName: true,
        groupAvatarUrl: true,
        createdBy: true,
        createdAt: true,
        updatedAt: true,
        chatMembers: {
          where: { userId: { not: userId } },
          select: {
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                avatarUrl: true,
              },
            },
          },
        },
        messages: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            senderId: true,
            content: true,
            type: true,
            createdAt: true,
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Private chat not found.",
      });
    }

    if (chat.chatMembers.length !== 1) {
      console.error("Private chat must have exactly two members.", { chatId });
      return res.status(409).json({
        message: "Private chat membership is invalid.",
      });
    }

    const recipientUser = chat.chatMembers[0].user;
    const { chatMembers: _chatMembers, messages, ...chatInfo } = chat;

    return res.status(200).json({
      message: "Private chat info sent.",
      chat: chatInfo,
      messages,
      recipientUser,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Chat connection failed.",
    });
  }
};

// send message
export const sendMessage = async (req: Request, res: Response) => {
  try {
    const { content, type, chatId } = req.body;
    const userId = req.userId;

    if (!userId || !z.uuid().safeParse(userId).success) {
      return res.status(401).json({
        message: "You are not authorised to send message.",
      });
    }

    if (typeof chatId !== "string" || !z.uuid().safeParse(chatId).success) {
      return res.status(400).json({
        message: "A valid chatId is required.",
      });
    }

    const membership = await prismaPg.chatMember.findUnique({
      where: {
        userId_chatId: {
          userId,
          chatId,
        },
      },
      select: { leftAt: true },
    });

    if (!membership || membership.leftAt !== null) {
      return res.status(403).json({
        message: "You are not a member of this chat.",
      });
    }

    const message = await prismaPg.message.create({
      data: {
        content,
        type,
        chatId,
        senderId: userId,
      },
    });

    const data = {
      id: message.id,
      chatId: message.chatId,
      type: message.type,
      content: message.content,
      senderId: message.senderId,
      createdAt: message.createdAt,
    };

    getSocketServer().to(chatId).emit("new-message", data);

    return res.status(200).json({
      message: "Message sent successfully.",
      data,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while sending message.",
    });
  }
};
