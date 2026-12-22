import { getSocketServer } from "../socket.js";
import { prismaPg } from "../db/pg.db.js";

export const broadcastUserStatus = async (
  userId: string,
  lastSeen: Date | null,
) => {
  const memberships = await prismaPg.chatMember.findMany({
    where: { userId, leftAt: null },
    select: { chatId: true },
  });

  const chats = memberships.map((item) => item.chatId);

  if (chats.length === 0) return;

  for (const chat of chats) {
    getSocketServer()
      .to(chat)
      .emit("user-status", { userId, lastSeen });
  }
};
