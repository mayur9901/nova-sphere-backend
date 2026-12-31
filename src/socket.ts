import type { Server as HttpServer } from "node:http";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { ACCESS_TOKEN_SECRET } from "./configs/env.js";
import { redis } from "./configs/redis.js";
import { prismaPg } from "./db/pg.db.js";
import { isValidUUID } from "./utils/validations/index.js";
import { addUserSocket, removeUserSocket } from "./utils/presence.js";
import { broadcastUserStatus } from "./utils/broadcast-presence.js";

let io: Server | undefined;

export const initializeSocket = (
  httpServer: HttpServer,
  frontendOrigin: string | undefined,
) => {
  io = new Server(httpServer, {
    cors: {
      origin: frontendOrigin,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie;
      const accessTokenCookie = cookieHeader
        ?.split(";")
        .map((cookie) => cookie.trim())
        .find((cookie) => cookie.startsWith("accessToken="));
      const accessToken = accessTokenCookie
        ? decodeURIComponent(accessTokenCookie.slice("accessToken=".length))
        : undefined;

      if (!accessToken) {
        return next(new Error("Authentication required."));
      }

      const decoded = jwt.verify(accessToken, ACCESS_TOKEN_SECRET, {
        algorithms: ["HS256"],
      });

      if (
        typeof decoded === "string" ||
        decoded.tokenType !== "access" ||
        typeof decoded.userId !== "string" ||
        typeof decoded.sessionId !== "string" ||
        !decoded.sessionId.startsWith("auth:session:")
      ) {
        return next(new Error("Authentication required."));
      }

      const sessionExists = await redis.exists(decoded.sessionId);
      if (!sessionExists) {
        return next(new Error("Session expired."));
      }

      socket.data.userId = decoded.userId;
      next();
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        return next(new Error("Authentication required."));
      }

      console.error("Socket authentication failed:", error);
      next(new Error("Authentication is temporarily unavailable."));
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.data.userId;
    socket.join(`user:${userId}`);
    
    try {
      const isFirstConnection = await addUserSocket(userId, socket.id);

      if (isFirstConnection) {
        await prismaPg.user.update({
          where: { id: userId },
          data: { lastSeen: null },
        });

        await broadcastUserStatus(userId, null);
      }
    } catch (error) {
      console.error(error);
    }
    // Join chat room
    socket.on("join-chat", async (chatId: unknown) => {
      if (typeof chatId !== "string" || !isValidUUID(chatId)) {
        socket.emit("chat-error", {
          message: "A valid chatId is required.",
        });
        return;
      }

      try {
        const membership = await prismaPg.chatMember.findUnique({
          where: {
            userId_chatId: {
              userId: socket.data.userId,
              chatId,
            },
          },
          select: { leftAt: true },
        });

        if (!membership || membership.leftAt !== null) {
          socket.emit("chat-error", {
            chatId,
            message: "You are not a member of this chat.",
          });
          return;
        }

        await socket.join(chatId);
        socket.emit("chat-joined", { chatId });
      } catch (error) {
        console.error("Joining chat room failed:", error);
        socket.emit("chat-error", {
          chatId,
          message: "Unable to join chat.",
        });
      }
    });

    // Leave chat room
    socket.on("leave-chat", async (chatId: unknown) => {
      if (typeof chatId !== "string" || !isValidUUID(chatId)) {
        return;
      }

      try {
        await socket.leave(chatId);
      } catch (error) {
        console.error("Leaving chat room failed:", error);
      }
    });

    // Disconnect user
    socket.on("disconnect", async (reason: unknown) => {
      try {
        const isLastConnection = await removeUserSocket(userId, socket.id);

        if (isLastConnection) {
          const lastSeen = new Date();

          await prismaPg.user.update({
            where: { id: userId },
            data: { lastSeen },
          });

          await broadcastUserStatus(userId, lastSeen);
        }
      } catch (error) {
        console.error(error);
      }
    });
  });

  return io;
};

export const getSocketServer = () => {
  if (!io) {
    throw new Error("Socket.IO has not been initialized.");
  }
  return io;
};
