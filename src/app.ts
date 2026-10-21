import "dotenv/config";
import express, { Request, Response } from "express";

const app = express();
const PORT = process.env.PORT;

app.use(express.json());

// Home route
app.get("/", (req: Request, res: Response) => {
  res.status(200).json({
    message: "Express.js with TypeScript is running!",
  });
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
