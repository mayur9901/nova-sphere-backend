import { UploadApiResponse } from "cloudinary";
import cloudinary from "../../configs/cloudinary.js";

const MESSAGE_ATTACHMENTS_FOLDER =
  "nova-sphere-messanger/message-attachments";

export const uploadCloudinaryMessageAttachments = async (
  buffer: Buffer,
  originalFilename?: string,
): Promise<UploadApiResponse> => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: MESSAGE_ATTACHMENTS_FOLDER,
        resource_type: "auto",
        ...(originalFilename ? { filename_override: originalFilename } : {}),
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        if (!result) {
          return reject(new Error("Cloudinary upload failed"));
        }

        resolve(result);
      },
    );

    uploadStream.on("error", reject);
    uploadStream.end(buffer);
  });
};

export const deleteCloudinaryMessageAttachment = async (
  publicId: string,
  resourceType: string,
): Promise<void> => {
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType,
  });

  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error(`Cloudinary deletion failed: ${result.result}`);
  }
};
