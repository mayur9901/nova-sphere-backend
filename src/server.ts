import { createServer } from "node:http";
import { app } from "./app.js";
import { prismaPg } from "./db/pg.db.js";
import { FRONTEND_ORIGIN, PORT } from "./configs/env.js";
import { connectRedis, redis } from "./configs/redis.js";
import { initializeSocket } from "./socket.js";

const httpServer = createServer(app);

const socketServer = initializeSocket(httpServer, FRONTEND_ORIGIN);

let cleanupPromise: Promise<void> | undefined;

const cleanup = () => {
  if (!cleanupPromise) {
    cleanupPromise = (async () => {
      const results = await Promise.allSettled([
        prismaPg.$disconnect(),
        ...(redis.isOpen ? [redis.quit()] : []),
      ]);

      for (const result of results) {
        if (result.status === "rejected") {
          console.error("Error during server cleanup:", result.reason);
        }
      }
    })();
  }

  return cleanupPromise;
};

httpServer.on("close", () => {
  void cleanup();
});

let isShuttingDown = false;
const shutdown = (signal: "SIGINT" | "SIGTERM") => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`${signal} received. Closing server...`);
  socketServer.close(() => {
    void cleanup();
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// Prisma pg db connection
(async () => {
  try {
    await prismaPg.$connect();
    console.log("Prisma pg connected");
  } catch (error) {
    console.error(error);
  }
})();

// redis connection
(async () => {
  await connectRedis();
})();

// Start the server
httpServer.listen((Number(PORT) || 8000), "0.0.0.0", () => {
  console.log(`Server running at port ${PORT}`);
});
