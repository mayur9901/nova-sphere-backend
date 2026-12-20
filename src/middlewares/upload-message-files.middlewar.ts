import multer from "multer";

export const uploadMessageFiles = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 10,
    fileSize: 10 * 1024 * 1024, // 10 MB per file
  },
}).array("files", 10);
