import { app } from "./app.js";
import { prismaPg } from "./db/pg.db.js";
import { PORT } from "./configs/env.js";
import { connectRedis } from "./configs/redis.js";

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
app.listen(PORT || 5000, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
