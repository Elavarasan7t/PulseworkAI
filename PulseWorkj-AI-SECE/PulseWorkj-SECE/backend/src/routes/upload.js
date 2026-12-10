import { Router } from "express";
import multer from "multer";
import { uploadBufferToCloudinary } from "../config/cloudinary.js";
import logger from "../config/logger.js";

const router = Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024,
    },
});

router.post("/", upload.single("file"), async (req, res) => {
    try {
        if (!req.file) {
            logger.warn("File upload rejected: no file uploaded");
            return res.status(400).json({ message: "No file uploaded" });
        }

        const result = await uploadBufferToCloudinary(req.file.buffer, {
            folder: "pulsework/files",
        });

        logger.info("File uploaded to Cloudinary", {
            publicId: result.public_id,
            originalName: req.file.originalname,
            resourceType: result.resource_type,
        });

        res.status(201).json({
            message: "File uploaded successfully",
            url: result.secure_url,
            publicId: result.public_id,
            originalName: req.file.originalname,
            resourceType: result.resource_type,
        });
    } catch (err) {
        logger.error("Cloudinary upload error", {
            error: err?.message,
            stack: err?.stack,
        });
        res.status(500).json({ message: "Failed to upload file to Cloudinary" });
    }
});

export default router;
