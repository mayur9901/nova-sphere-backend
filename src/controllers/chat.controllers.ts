import { Request as ExpressReqest, Response } from "express";
import { prismaPg } from "../db/pg.db.js";
import { getSocketServer } from "../socket.js";
import { isValidUUID } from "../utils/validations/index.js";
import {
  deleteCloudinaryMessageAttachment,
  uploadCloudinaryMessageAttachments,
} from "../services/cloudinary/message-attachments.js";
import { ChatType, MessageType, UserRole } from "../generated/prisma/enums.js";
import {
  deleteCloudinaryAvatar,
  uploadCloudinaryAvatar,
} from "../services/cloudinary/avatar.js";
import { createGroupValidationSchema } from "../utils/validations/chat.validations.js";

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
    if (!userId || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authenticated user is invalid.",
      });
    }

    if (typeof recipientId !== "string" || !isValidUUID(recipientId)) {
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

// get chat info by chatId
export const getChatInfoByChatId = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const chatId = req.body?.chatId;
    if (!userId || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authenticated user is invalid.",
      });
    }

    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "A valid chatId is required.",
      });
    }

    const chat = await prismaPg.chat.findFirst({
      where: {
        id: chatId,
        chatMembers: { some: { userId, leftAt: null } },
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
          where: { leftAt: null },
          select: {
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                avatarUrl: true,
                lastSeen: true,
              },
            },
            role: true,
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
            messageAttachments: {
              select: {
                id: true,
                fileUrl: true,
                publicId: true,
                fileName: true,
                mimeType: true,
                resourceType: true,
                fileSize: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Private chat not found.",
      });
    }

    if (chat.chatMembers.length !== 2 && chat.type === ChatType.private) {
      console.error("Private chat must have exactly two members.", { chatId });
      return res.status(409).json({
        message: "Private chat membership is invalid.",
      });
    }

    // Find and add unread messages to message reads table
    const unreadMessages = await prismaPg.message.findMany({
      where: {
        senderId: { not: userId },
        chatId,
        messageReads: {
          none: {
            userId,
          },
        },
      },
      select: {
        id: true,
      },
    });

    const unreadMessagesToStore = unreadMessages.map((msg) => ({
      messageId: msg.id,
      userId: userId,
    }));

    await prismaPg.messageRead.createMany({
      data: unreadMessagesToStore,
      skipDuplicates: true,
    });

    getSocketServer().to(chatId).emit("message-read", { chatId });

    const privateRecipientUser = chat.chatMembers.filter(
      (member) => member.user.id !== userId,
    );

    const recipientUser =
      chat.type === ChatType.private
        ? privateRecipientUser[0].user
        : {
            name: chat.groupName,
            avatarUrl: chat.groupAvatarUrl,
          };
    const { chatMembers, messages, ...chatInfo } = chat;

    return res.status(200).json({
      message: "Private chat info sent.",
      chat: { ...chatInfo, members: chatMembers.length },
      messages,
      recipientUser,
      chatMembers,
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
  const uploadedFiles: Array<{
    publicId: string;
    resourceType: string;
  }> = [];

  try {
    const { content, chatId } = req.body;
    const userId = req.userId;
    const files = (req.files ?? []) as Express.Multer.File[];

    if (!content && files.length === 0) {
      return res.status(400).json({
        message: "Message content or attachments are required.",
      });
    }

    if (!userId || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "You are not authorised to send message.",
      });
    }

    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "A valid chatId is required.",
      });
    }

    const chat = await prismaPg.chat.findFirst({
      where: {
        id: chatId,
        chatMembers: { some: { userId, leftAt: null } },
      },
      select: {
        type: true,
        chatMembers: {
          where: { leftAt: null },
          select: {
            userId: true,
            user: {
              select: { id: true, avatarUrl: true, name: true, username: true },
            },
          },
        },
      },
    });

    if (!chat) {
      return res.status(403).json({
        message: "You are not a member of this chat.",
      });
    }

    const recipientId =
      chat.type === ChatType.private
        ? chat.chatMembers.find((member) => member.userId !== userId)?.userId
        : undefined;

    const senderInfo =
      chat.type === ChatType.private
        ? chat.chatMembers.find((member) => member.user)
        : undefined;

    if (chat.type === ChatType.private && !recipientId) {
      return res.status(409).json({
        message: "Private chat membership is invalid.",
      });
    }

    const attachments = await Promise.all(
      files.map(async (file) => {
        const uploaded = await uploadCloudinaryMessageAttachments(file.buffer);
        uploadedFiles.push({
          publicId: uploaded.public_id,
          resourceType: uploaded.resource_type,
        });

        return {
          fileUrl: uploaded.secure_url,
          publicId: uploaded.public_id,
          fileName: file.originalname,
          mimeType: file.mimetype,
          resourceType: uploaded.resource_type,
          fileSize: String(file.size),
        };
      }),
    );

    const messageType =
      attachments.length === 0
        ? MessageType.text
        : content?.trim()
          ? MessageType.mixed
          : MessageType.file;

    const message = await prismaPg.$transaction(async (tx) => {
      const createdMessage = await tx.message.create({
        data: {
          content: content?.trim() || null,
          type: messageType,
          chatId,
          senderId: userId,
          messageAttachments: {
            createMany: { data: attachments },
          },
        },
        include: {
          messageAttachments: true,
        },
      });

      await tx.chat.update({
        where: { id: chatId },
        data: { updatedAt: new Date() },
      });

      return createdMessage;
    });

    const data = {
      id: message.id,
      chatId: message.chatId,
      type: message.type,
      content: message.content,
      senderId: message.senderId,
      createdAt: message.createdAt,
      messageAttachments: message.messageAttachments,
    };

    const io = getSocketServer();

    if (recipientId) {
      io.to(`user:${recipientId}`).emit("new-message", { data, senderInfo });
    } else {
      io.to(chatId).emit("new-message", { data });
    }

    return res.status(200).json({
      message: "Message sent successfully.",
      data,
    });
  } catch (error) {
    console.error(error);

    await Promise.allSettled(
      uploadedFiles.map((file) =>
        deleteCloudinaryMessageAttachment(file.publicId, file.resourceType),
      ),
    );

    return res.status(500).json({
      message: "An error accured while sending message.",
    });
  }
};

// Create message reades
export const addNewMessageRead = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const { messageId } = req.body;

    if (
      typeof messageId !== "string" ||
      typeof userId !== "string" ||
      !isValidUUID(userId) ||
      !isValidUUID(messageId)
    ) {
      return res.status(400).json({
        message: "Missing user id or message id.",
      });
    }

    await prismaPg.messageRead.create({
      data: {
        messageId,
        userId,
      },
    });

    return res.status(200).json({
      message: "Message read created successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error occurred while creating message read.",
    });
  }
};

// Get chats
export const getChats = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(400).json({
        message: "Invalid user id.",
      });
    }

    const chats = await prismaPg.chat.findMany({
      where: {
        chatMembers: {
          some: {
            userId,
            leftAt: null,
          },
        },
        OR: [
          {
            updatedAt: {
              gt: prismaPg.chat.fields.createdAt,
            },
          },
          {
            type: ChatType.group,
          },
        ],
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
        _count: {
          select: {
            messages: {
              where: {
                senderId: { not: userId },
                messageReads: { none: { userId } },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    const chatsWithDisplayInfo = chats.map((chat) => {
      const otherUser =
        chat.type === "private" ? chat.chatMembers[0]?.user : undefined;

      return {
        ...chat,
        name:
          chat.type === "group" ? chat.groupName : (otherUser?.name ?? null),
        avatarUrl:
          chat.type === "group"
            ? chat.groupAvatarUrl
            : (otherUser?.avatarUrl ?? null),
        username:
          chat.type === "private" ? (otherUser?.username ?? null) : null,
        unreadMessagesCount: chat._count.messages,
      };
    });

    return res.status(200).json({
      message: "Chats fetched successfully.",
      chats: chatsWithDisplayInfo,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while get chats.",
    });
  }
};

// Delete message
export const deleteMessage = async (req: Request, res: Response) => {
  try {
    const { messageId } = req.body;
    const userId = req.userId;

    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    if (typeof messageId !== "string" || !isValidUUID(messageId)) {
      return res.status(400).json({
        message: "Invalid fileId or messageId.",
      });
    }

    // Get message from database
    const message = await prismaPg.message.findFirst({
      where: { id: messageId },
      select: {
        id: true,
        senderId: true,
        chatId: true,
        messageAttachments: {
          select: {
            publicId: true,
            resourceType: true,
          },
        },
      },
    });

    if (!message) {
      return res.status(404).json({
        message: "Message with this message id not found.",
      });
    }

    if (userId !== message?.senderId) {
      return res.status(403).json({
        message: "You are not authorized to delete this message.",
      });
    }

    // Delete message
    await prismaPg.message.delete({
      where: { id: messageId },
    });

    // Delete message attachments
    try {
      const deletionResults = await Promise.allSettled(
        message.messageAttachments.map((attachment) =>
          deleteCloudinaryMessageAttachment(
            attachment.publicId,
            attachment.resourceType,
          ),
        ),
      );

      if (deletionResults.some((result) => result.status === "rejected")) {
        throw new Error("Failed to delete some attachments from Cloudinary.");
      }
    } catch (error) {
      console.error("Cloudinary deletation failed: ", {
        attachments: message.messageAttachments,
        error,
      });
    }

    // Socket event
    getSocketServer().to(message.chatId).emit("message-deleted", {
      messageId,
      chatId: message.chatId,
    });

    // Response
    return res.status(200).json({
      message: "Message deleted successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while deleting message.",
    });
  }
};

// Delete message file
export const deleteMessageFile = async (req: Request, res: Response) => {
  try {
    const { fileId, messageId } = req.body;
    const userId = req.userId;

    if (!isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    if (!isValidUUID(fileId) || !isValidUUID(messageId)) {
      return res.status(400).json({
        message: "Invalid fileId or messageId.",
      });
    }

    // Find attachment
    const attachment = await prismaPg.messageAttachment.findFirst({
      where: {
        id: fileId,
        messageId,
      },
      select: {
        id: true,
        publicId: true,
        resourceType: true,
        message: {
          select: {
            id: true,
            senderId: true,
            chatId: true,
            type: true,
            content: true,
            _count: {
              select: {
                messageAttachments: true,
              },
            },
          },
        },
      },
    });

    if (!attachment) {
      return res.status(404).json({
        message: "Attachment not found.",
      });
    }

    // Get message from attachment
    const message = attachment.message;

    if (attachment?.message.senderId !== userId) {
      return res.status(403).json({
        message: "You are not allowed to delete this file.",
      });
    }

    // Delete attachments from database
    const deleteFile = async (): Promise<
      "message-deleted" | "file-deleted"
    > => {
      if (
        message?._count.messageAttachments === 1 &&
        message?.type === MessageType.file
      ) {
        await prismaPg.message.delete({
          where: { id: messageId },
        });

        return "message-deleted";
      } else if (
        message?._count.messageAttachments === 1 &&
        message.type === MessageType.mixed
      ) {
        await prismaPg.$transaction(async (tx) => {
          await tx.messageAttachment.delete({
            where: { id: fileId },
          });

          await tx.message.update({
            where: { id: messageId },
            data: { type: MessageType.text },
          });
        });

        return "file-deleted";
      } else {
        await prismaPg.messageAttachment.delete({
          where: { id: fileId },
        });

        return "file-deleted";
      }
    };

    const deleteFileResult = await deleteFile();

    // Delete files from cloudinary
    try {
      await deleteCloudinaryMessageAttachment(
        attachment.publicId,
        attachment.resourceType,
      );
    } catch (error) {
      console.error("cloudinary attachment failed.", {
        fileId,
        publicId: attachment.publicId,
        error,
      });
    }

    // Socket events
    if (deleteFileResult === "message-deleted") {
      getSocketServer().to(message.chatId).emit("message-deleted", {
        messageId,
        chatId: message.chatId,
      });
    }

    if (deleteFileResult === "file-deleted") {
      getSocketServer()
        .to(message?.chatId!)
        .emit("file-deleted", { fileId, messageId, chatId: message?.chatId });
    }

    // Response
    return res.status(200).json({
      message: "File deleted successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An Error accured while delete file.",
    });
  }
};

// Create group
export const createGroup = async (req: Request, res: Response) => {
  const groupAvatar: { url: string | null; publicId: string | null } = {
    url: null,
    publicId: null,
  };

  try {
    const userId = req.userId;
    const groupAvatarFile = req.file;

    // Validate group name and group members
    let parsedGroupMembers;
    try {
      parsedGroupMembers = JSON.parse(req.body.groupMembers);
    } catch (error) {
      return res.status(400).json({
        message: "Invalid group members format.",
      });
    }

    const result = createGroupValidationSchema.safeParse({
      groupName: req.body.groupName,
      groupMembers: parsedGroupMembers,
    });

    if (!result.success) {
      return res.status(400).json({
        message: "Invalid group details.",
        errors: result.error.flatten(),
      });
    }

    const { groupName, groupMembers } = result.data;

    // Verify userId
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    // Verify maximum group members
    if (groupMembers.length > 99) {
      return res.status(400).json({
        message: "Only 100 members are allowed in a group.",
      });
    }

    // Verify duplicate group members
    if (new Set(groupMembers).size !== groupMembers.length) {
      return res.status(400).json({
        message: "Duplicate group members are not allowed.",
      });
    }

    // Group creator cannot be admin and member at the same time
    if (groupMembers.includes(userId)) {
      return res.status(400).json({
        message: "You cannot add yourself as another group member.",
      });
    }

    // Check user and group members exist in database
    const users = await prismaPg.user.findMany({
      where: {
        id: {
          in: [userId, ...groupMembers],
        },
      },
      select: { id: true, name: true, username: true, avatarUrl: true },
    });

    const existingUserIds = new Set(users.map(({ id }) => id));
    if (!existingUserIds.has(userId)) {
      return res.status(401).json({
        message: "Authenticated user no longer exists.",
      });
    }

    const isMissingMember = groupMembers.some((id) => !existingUserIds.has(id));

    if (isMissingMember) {
      return res.status(404).json({
        message: "Some users not found.",
      });
    }

    // Uplaod avatar in cloudinary
    if (groupAvatarFile) {
      const uploadedImage = await uploadCloudinaryAvatar(
        groupAvatarFile.buffer,
      );
      groupAvatar.url = uploadedImage.secure_url;
      groupAvatar.publicId = uploadedImage.public_id;
    }

    // Create chat
    const chat = await prismaPg.chat.create({
      data: {
        type: ChatType.group,
        groupName: groupName.trim(),
        groupAvatarUrl: groupAvatar.url,
        groupAvatarPublicId: groupAvatar.publicId,
        createdBy: userId,
        chatMembers: {
          createMany: {
            data: [
              { userId, role: UserRole.admin, joinedAt: new Date() },
              ...groupMembers.map((id) => ({
                userId: id,
                role: UserRole.member,
                joinedAt: new Date(),
              })),
            ],
          },
        },
      },
    });

    users.map((user) => {
      getSocketServer().to(`user:${user.id}`).emit("group-created", {
        chatId: chat.id,
        name: chat.groupName,
        avatarUrl: chat.groupAvatarUrl,
      });
    });

    // Response
    return res.status(201).json({
      message: "Group created successfully.",
      chat,
    });
  } catch (error) {
    console.error(error);

    try {
      if (groupAvatar.publicId) {
        await deleteCloudinaryAvatar(groupAvatar.publicId);
      }
    } catch (error) {
      console.error("Error accured while delete cloudinary avatar: ", {
        publicId: groupAvatar.publicId,
        error,
      });
    }

    return res.status(500).json({
      message: "An error accured while creating group.",
    });
  }
};

// Clear chat
export const clearChat = async (req: Request, res: Response) => {
  try {
    const { chatId } = req.body;
    const userId = req.userId;

    // Verify chatId
    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "Invalid chatId.",
      });
    }

    // Verify userId
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    // Fetch chat
    const chat = await prismaPg.chat.findFirst({
      where: { id: chatId },
      select: {
        type: true,
        chatMembers: {
          where: { userId },
          select: { role: true },
        },
        messages: {
          select: {
            messageAttachments: {
              select: {
                publicId: true,
                resourceType: true,
              },
            },
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Chat not found.",
      });
    }

    const membership = chat.chatMembers[0];

    if (!membership) {
      return res.status(403).json({
        message: "You are not a member of this chat.",
      });
    }

    // Verify group user role
    if (
      chat.type === ChatType.group &&
      chat.chatMembers[0].role !== UserRole.admin
    ) {
      return res.status(400).json({
        message: "Only admins can clear chat.",
      });
    }

    // Delete messages
    await prismaPg.message.deleteMany({
      where: { chatId },
    });

    // Collect and delete Cloudinary attachments.
    const deletionPromises = chat.messages.flatMap((msg) =>
      msg.messageAttachments.map((file) =>
        deleteCloudinaryMessageAttachment(file.publicId, file.resourceType),
      ),
    );

    const deletionResults = await Promise.allSettled(deletionPromises);

    const failedDeletions = deletionResults.filter(
      (result) => result.status === "rejected",
    );

    if (failedDeletions.length > 0) {
      console.error("Some Cloudinary files could not be deleted.", {
        chatId,
        failedCount: failedDeletions.length,
        allAttachments: chat.messages.flatMap((msg) =>
          msg.messageAttachments.map((file) => ({
            publicId: file.publicId,
            resourceType: file.resourceType,
          })),
        ),
      });
    }

    // Socket event and response
    getSocketServer().to(chatId).emit("clear-chat", { chatId });

    return res.status(200).json({
      message:
        failedDeletions.length > 0
          ? "Chat cleared, but some attachments could not be deleted."
          : "Chat cleared successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while clear chat.",
    });
  }
};

// Delete group
export const deleteGroup = async (req: Request, res: Response) => {
  try {
    const { chatId } = req.body;
    const userId = req.userId;

    // Verify chatId
    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "Invalid chatId.",
      });
    }

    // Verify userId
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    // Fetch chat
    const chat = await prismaPg.chat.findFirst({
      where: { id: chatId },
      select: {
        type: true,
        groupAvatarPublicId: true,
        chatMembers: {
          where: { userId, leftAt: null },
          select: { role: true },
        },
        messages: {
          select: {
            messageAttachments: {
              select: {
                publicId: true,
                resourceType: true,
              },
            },
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Group not found.",
      });
    }

    const membership = chat.chatMembers[0];

    if (!membership) {
      return res.status(403).json({
        message: "You are not a member of this group.",
      });
    }

    // Verify chat type
    if (chat.type !== ChatType.group) {
      return res.status(400).json({
        message: "This operation is only allowed for group chats.",
      });
    }

    // Verify group user role
    if (
      chat.type === ChatType.group &&
      chat.chatMembers[0].role !== UserRole.admin
    ) {
      return res.status(403).json({
        message: "Only admins can delete group.",
      });
    }

    // Delete group
    await prismaPg.chat.delete({
      where: { id: chatId },
    });

    // Delete group avatar from Cloudinary
    if (chat.groupAvatarPublicId) {
      try {
        await deleteCloudinaryAvatar(chat.groupAvatarPublicId);
      } catch (error) {
        console.error("Group avatar deletation failed: ", {
          groupAvatarPublicId: chat.groupAvatarPublicId,
          error,
        });
      }
    }

    // Collect and delete Cloudinary attachments.
    const deletionPromises = chat.messages.flatMap((msg) =>
      msg.messageAttachments.map((file) =>
        deleteCloudinaryMessageAttachment(file.publicId, file.resourceType),
      ),
    );

    const deletionResults = await Promise.allSettled(deletionPromises);

    const failedDeletions = deletionResults.filter(
      (result) => result.status === "rejected",
    );

    if (failedDeletions.length > 0) {
      console.error("Some Cloudinary files could not be deleted.", {
        chatId,
        failedCount: failedDeletions.length,
        allAttachments: chat.messages.flatMap((msg) =>
          msg.messageAttachments.map((file) => ({
            publicId: file.publicId,
            resourceType: file.resourceType,
          })),
        ),
      });
    }

    // Socket event and respone
    getSocketServer().to(chatId).emit("group-deleted", { chatId });

    return res.status(200).json({
      message:
        failedDeletions.length > 0
          ? "Group deleted, but some attachments could not be deleted."
          : "Group deleted successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while delete group.",
    });
  }
};

// Change group member role
export const changeGroupMemberRole = async (req: Request, res: Response) => {
  try {
    const { chatId, memberId, role } = req.body;
    const userId = req.userId;

    // Verify chat id and member id
    if (
      typeof chatId !== "string" ||
      !isValidUUID(chatId) ||
      typeof memberId !== "string" ||
      !isValidUUID(memberId)
    ) {
      return res.status(400).json({
        message: "Invalid chat id or member id",
      });
    }

    // Verify user id
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    // Prevent user from changing its own role
    if (userId === memberId) {
      return res.status(400).json({
        message: "You cannot change your own role.",
      });
    }

    // Verify valid role
    const isValidRole = role === UserRole.admin || role === UserRole.member;
    if (!isValidRole) {
      return res.status(400).json({
        message: "Invalid role recived.",
      });
    }

    // Fetch chat
    const chat = await prismaPg.chat.findFirst({
      where: { id: chatId },
      select: {
        type: true,
        chatMembers: {
          where: {
            userId: { in: [userId, memberId] },
            leftAt: null,
          },
          select: {
            userId: true,
            role: true,
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Group not found.",
      });
    }

    // Verify chat type
    if (chat.type !== ChatType.group) {
      return res.status(400).json({
        message: "This operation is only allowed in group chats.",
      });
    }

    // Verify requester and target member roles
    const requester = chat.chatMembers.find(
      (member) => member.userId === userId,
    );

    const targetMember = chat.chatMembers.find(
      (member) => member.userId === memberId,
    );

    if (requester?.role !== UserRole.admin) {
      return res.status(403).json({
        message: "You are not allowed to change member role.",
      });
    }

    if (!targetMember) {
      return res.status(404).json({
        message: "Member not found.",
      });
    }

    if (targetMember.role === role) {
      return res.status(400).json({
        message: "Member already has this role.",
      });
    }

    // Change role
    await prismaPg.chatMember.update({
      where: {
        userId_chatId: {
          userId: memberId,
          chatId: chatId,
        },
      },
      data: { role },
    });

    // Response
    return res.status(200).json({
      message: "Group member role changed successfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while changing member role.",
    });
  }
};

// Add member in group
export const addMemberInGroup = async (req: Request, res: Response) => {
  try {
    const { chatId, memberId } = req.body;
    const userId = req.userId;

    // Verify chat id and member id
    if (
      typeof chatId !== "string" ||
      !isValidUUID(chatId) ||
      typeof memberId !== "string" ||
      !isValidUUID(memberId)
    ) {
      return res.status(400).json({
        message: "Invalid chat id or member id",
      });
    }

    // Verify user id
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    const chat = await prismaPg.chat.findFirst({
      where: { id: chatId },
      select: {
        type: true,
        groupName: true,
        groupAvatarUrl: true,
        chatMembers: {
          where: { userId: { in: [userId, memberId] } },
          select: {
            userId: true,
            role: true,
            leftAt: true,
          },
        },
        _count: {
          select: {
            chatMembers: {
              where: { chatId, leftAt: null },
            },
          },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Group not found.",
      });
    }

    // Verify chat type
    if (chat.type !== ChatType.group) {
      return res.status(400).json({
        message: "This operation is only allowed in group chats.",
      });
    }

    // Verify requester and target member
    const requester = chat.chatMembers.find(
      (member) => member.userId === userId,
    );

    const targetMember = chat.chatMembers.find(
      (member) => member.userId === memberId,
    );

    if (
      !requester ||
      requester.leftAt !== null ||
      requester.role !== UserRole.admin
    ) {
      return res.status(403).json({
        message: "You are not allowed add member.",
      });
    }

    if (targetMember && targetMember.leftAt === null) {
      return res.status(400).json({
        message: "This member already exist.",
      });
    }

    if (chat._count.chatMembers >= 100) {
      return res.status(409).json({
        message: "Maximum 100 members are allowed.",
      });
    }

    // Verify valid user
    const member = await prismaPg.user.findUnique({
      where: { id: memberId },
      select: { id: true, name: true, username: true, avatarUrl: true },
    });

    if (!member) {
      return res.status(404).json({
        message: "Member not exist.",
      });
    }

    // Add or rejoin member
    const joinedAt = new Date();

    await prismaPg.$transaction(async (tx) => {
      await tx.chatMember.upsert({
        where: {
          userId_chatId: {
            userId: memberId,
            chatId,
          },
        },
        create: {
          userId: memberId,
          chatId,
          role: UserRole.member,
          joinedAt,
          leftAt: null,
        },
        update: {
          role: UserRole.member,
          joinedAt,
          leftAt: null,
        },
      });

      // Find and mark old messages as read
      const oldMessages = await tx.message.findMany({
        where: {
          chatId,
          senderId: { not: memberId },
          createdAt: {
            lt: joinedAt,
          },
        },
        select: {
          id: true,
        },
      });

      await tx.messageRead.createMany({
        data: oldMessages.map((message) => ({
          messageId: message.id,
          userId: memberId,
          readAt: joinedAt,
        })),
        skipDuplicates: true,
      });
    });

    getSocketServer().to(`user:${memberId}`).emit("you-joined-group", {
      chatId,
      name: chat.groupName,
      avatarUrl: chat.groupAvatarUrl,
    });

    getSocketServer().to(chatId).emit("member-joined", {
      id: memberId,
      name: member.name,
      username: member.username,
      avatarUrl: member.avatarUrl,
      chatId,
      role: UserRole.member,
      joinedAt,
    });

    // Rejoin member response
    if (targetMember && targetMember.leftAt !== null) {
      return res.status(200).json({
        message: "Member joined sucessfully.",
      });
    }

    // new member response
    return res.status(201).json({
      message: "Member joined sucessfully.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "An error accured while adding member.",
    });
  }
};

// Remove member from group or leave group
type GroupMembershipAction = "leave" | "remove";

const updateGroupMembership = async (
  req: Request,
  res: Response,
  action: GroupMembershipAction,
) => {
  try {
    const { chatId, memberId } = req.body;
    const userId = req.userId;

    // Validate authenticated user
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    // Validate chat ID
    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "Invalid chat ID.",
      });
    }

    // A remove action requires a target member ID.
    if (
      action === "remove" &&
      (typeof memberId !== "string" || !isValidUUID(memberId))
    ) {
      return res.status(400).json({
        message: "Invalid member ID.",
      });
    }

    // A leave action always targets the authenticated user.
    const targetUserId = action === "leave" ? userId : memberId;

    if (targetUserId === userId && action === "remove") {
      return res.status(400).json({
        message: "Use the leave group action to remove yourself.",
      });
    }

    const now = new Date();

    const result = await prismaPg.$transaction(
      async (tx) => {
        const chat = await tx.chat.findFirst({
          where: {
            id: chatId,
            type: ChatType.group,
          },
          select: {
            id: true,
            chatMembers: {
              where: {
                userId: { in: [userId, targetUserId] },
                leftAt: null,
              },
              select: {
                userId: true,
                role: true,
              },
            },
          },
        });

        if (!chat) {
          return {
            status: 404,
            message: "Group not found.",
          };
        }

        const requester = chat.chatMembers.find(
          (member) => member.userId === userId,
        );

        const targetMember = chat.chatMembers.find(
          (member) => member.userId === targetUserId,
        );

        // Requester must be an active member.
        if (!requester) {
          return {
            status: 403,
            message: "You are not an active member of this group.",
          };
        }

        // Removing another member requires admin permission.
        if (action === "remove" && requester.role !== UserRole.admin) {
          return {
            status: 403,
            message: "Only group admins can remove members.",
          };
        }

        if (!targetMember) {
          return {
            status: 404,
            message: "Member not found in this group.",
          };
        }

        // Do not allow the last active admin to leave or be removed.
        if (targetMember.role === UserRole.admin) {
          const adminCount = await tx.chatMember.count({
            where: {
              chatId,
              role: UserRole.admin,
              leftAt: null,
            },
          });

          if (adminCount <= 1) {
            return {
              status: 400,
              message:
                "The last admin cannot leave or be removed. Assign another admin first.",
            };
          }
        }

        // Mark membership as inactive; preserve the membership row.
        const updated = await tx.chatMember.updateMany({
          where: {
            userId: targetUserId,
            chatId,
            leftAt: null,
          },
          data: {
            leftAt: now,
          },
        });

        if (updated.count === 0) {
          return {
            status: 409,
            message: "This member is no longer active in the group.",
          };
        }

        return {
          status: 200,
          message:
            action === "leave"
              ? "You left the group successfully."
              : "Member removed successfully.",
          data: {
            chatId,
            memberId: targetUserId,
            leftAt: now,
          },
        };
      },
      {
        isolationLevel: "Serializable",
      },
    );

    if (result.status !== 200) {
      return res.status(result.status).json({
        message: result.message,
      });
    }

    // Notify members in the group room.
    getSocketServer()
      .to(chatId)
      .emit(action === "leave" ? "member-left" : "member-removed", {
        chatId,
        memberId: targetUserId,
        leftAt: now,
      });

    getSocketServer().to(`user:${targetUserId}`).emit("left-group", { chatId });

    return res.status(200).json({
      message: result.message,
      data: result.data,
    });
  } catch (error) {
    console.error("Group membership update error:", error);

    // Serializable transactions can fail when concurrent
    // operations modify the same data.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2034"
    ) {
      return res.status(409).json({
        message: "A concurrent group update occurred. Please try again.",
      });
    }

    return res.status(500).json({
      message: "An error accured while remove member.",
    });
  }
};

export const leaveGroup = (req: Request, res: Response) =>
  updateGroupMembership(req, res, "leave");

export const removeGroupMember = (req: Request, res: Response) =>
  updateGroupMembership(req, res, "remove");

// Update group info
export const editGroupInfo = async (req: Request, res: Response) => {
  const groupAvatar: { url: string | null; publicId: string | null } = {
    url: null,
    publicId: null,
  };

  try {
    const { chatId, groupName } = req.body;
    const userId = req.userId;
    const groupAvatarFile = req.file;

    // Verify chat id
    if (typeof chatId !== "string" || !isValidUUID(chatId)) {
      return res.status(400).json({
        message: "Invalid chat id.",
      });
    }

    // Verify user id
    if (typeof userId !== "string" || !isValidUUID(userId)) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    const chat = await prismaPg.chat.findFirst({
      where: { id: chatId },
      select: {
        type: true,
        groupAvatarUrl: true,
        groupAvatarPublicId: true,
        groupName: true,
        chatMembers: {
          where: { userId, leftAt: null },
          select: { role: true },
        },
      },
    });

    if (!chat) {
      return res.status(404).json({
        message: "Group not found.",
      });
    }

    if (chat.type !== ChatType.group) {
      return res.status(400).json({
        message: "This action is allowed only for group chats.",
      });
    }

    if (chat.chatMembers[0].role !== UserRole.admin) {
      return res.status(403).json({
        message: "Only group members can edit group info.",
      });
    }

    if (!groupAvatarFile && chat.groupName === groupName) {
      return res.status(400).json({
        message: "No changes detected.",
      });
    }

    // Uplaod avatar in cloudinary
    if (groupAvatarFile) {
      const uploadedImage = await uploadCloudinaryAvatar(
        groupAvatarFile.buffer,
      );
      groupAvatar.url = uploadedImage.secure_url;
      groupAvatar.publicId = uploadedImage.public_id;
    }

    const updatedChat = await prismaPg.chat.update({
      where: { id: chatId, type: ChatType.group },
      data: {
        groupName,
        groupAvatarUrl: groupAvatarFile ? groupAvatar.url : chat.groupAvatarUrl,
        groupAvatarPublicId: groupAvatarFile
          ? groupAvatar.publicId
          : chat.groupAvatarPublicId,
      },
    });

    if (chat.groupAvatarPublicId) {
      try {
        await deleteCloudinaryAvatar(chat.groupAvatarPublicId);
      } catch (error) {
        console.error("Failed to delete old group avatar: ", {
          publicId: chat.groupAvatarPublicId,
          error,
        });
      }
    }

    getSocketServer().to(chatId).emit("group-info-updated", {
      groupName: updatedChat.groupName,
      groupAvatarUrl: updatedChat.groupAvatarUrl,
    });

    return res.status(200).json({
      message: "Group info updated successfully.",
      updatedGroupInfo: {
        groupName: updatedChat.groupName,
        groupAvatarUrl: updatedChat.groupAvatarUrl,
      },
    });
  } catch (error) {
    console.error("Failed to edit group info: ", {
      publicId: groupAvatar.publicId,
      error,
    });
    return res.status(500).json({
      message: "An error accured to edit group info.",
    });
  }
};
