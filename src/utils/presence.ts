import { redis } from "../configs/redis.js";

const getPresenceKey = (userId: string) => `presence:user:${userId}`;

export const addUserSocket = async (userId: string, socketId: string) => {
  const key = getPresenceKey(userId);

  await redis.sAdd(key, socketId);

  return (await redis.sCard(key)) === 1;
};

export const removeUserSocket = async (userId: string, socketId: string) => {
  const key = getPresenceKey(userId);

  await redis.sRem(key, socketId);

  return (await redis.sCard(key)) === 0;
};

export const isUserOnline = async (userId: string) => {
  const count = await redis.sCard(getPresenceKey(userId));

  return count > 0;
};
