import { createServer } from "node:http";
import { app } from "./app.js";
import { prismaPg } from "./db/pg.db.js";
import { FRONTEND_ORIGIN, PORT } from "./configs/env.js";
import { connectRedis } from "./configs/redis.js";
import { initializeSocket } from "./socket.js";

const httpServer = createServer(app);

initializeSocket(httpServer, FRONTEND_ORIGIN);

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
httpServer.listen(PORT || 8000, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
