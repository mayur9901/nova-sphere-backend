import { UploadApiResponse } from "cloudinary";
import { Readable } from "node:stream";
import cloudinary from "../../configs/cloudinary.js";

export const uploadCloudinaryAvatar = async (
  buffer: Buffer,
): Promise<UploadApiResponse> => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "nova-sphere-messanger/avatar",
        resource_type: "image",
        transformation: [
          {
            width: 300,
            height: 300,
            crop: "fill",
            gravity: "auto",
          },
        ],
      },
      (error, result) => {
        if (error) return reject(error);

        if (!result) {
          return reject(new Error("Cloudinary upload failed"));
        }

        resolve(result);
      },
    );

    Readable.from(buffer).pipe(uploadStream);
  });
};

export const deleteCloudinaryAvatar = async (
  publicId: string,
): Promise<void> => {
  await cloudinary.uploader.destroy(publicId);
};
