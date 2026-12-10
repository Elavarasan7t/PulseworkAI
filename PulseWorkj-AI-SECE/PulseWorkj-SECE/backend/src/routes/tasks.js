import path from "node:path";
import { Router } from "express";
import mongoose from "mongoose";
import multer from "multer";

import Task from "../models/Tasks.js";
import WorkspaceUserMap from "../models/wsUserMap.js";
import cloudinary, { uploadBufferToCloudinary } from "../config/cloudinary.js";
import logger from "../config/logger.js";

const router = Router();

const MAX_ATTACHMENTS_PER_TASK = 5;
const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024;

const getMaxAttachmentsPerTask = () => MAX_ATTACHMENTS_PER_TASK;

const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_ATTACHMENT_SIZE_BYTES,
        files: MAX_ATTACHMENTS_PER_TASK,
    },
}).any();

const parseTaskAttachments = (req, res, next) => {
    uploadMiddleware(req, res, (err) => {
        if (err) {
            logger.warn("Attachment upload parsing failed", {
                userId: req.user?.userId,
                code: err.code,
                error: err.message,
            });
            if (err instanceof multer.MulterError) {
                const message =
                    err.code === "LIMIT_FILE_SIZE"
                        ? "Each attachment must be 5 MB or smaller."
                        : err.code === "LIMIT_FILE_COUNT"
                            ? `You can attach at most ${MAX_ATTACHMENTS_PER_TASK} files per task.`
                            : err.message;
                return res.status(400).json({ message });
            }

            return res.status(400).json({
                message: err.message || "Failed to parse uploaded attachments.",
            });
        }

        const files = Array.isArray(req.files) ? req.files : [];

        req.uploadedFiles = files.map((file) => {
            const normalizedMimeType = file.mimetype || "application/octet-stream";
            const detectedExtension = path
                .extname(file.originalname || "")
                .replace(/^\./, "")
                .toLowerCase();

            return {
                ...file,
                normalizedMimeType,
                detectedExtension,
                cloudinaryResourceType: normalizedMimeType.startsWith("image/")
                    ? "image"
                    : "raw",
            };
        });

        next();
    });
};

const isCloudinaryConfigured = () =>
    Boolean(
        process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
        process.env.CLOUDINARY_API_KEY?.trim() &&
        process.env.CLOUDINARY_API_SECRET?.trim()
    );

const uploadAttachmentBuffer = async ({
    buffer,
    originalName,
    mimeType,
    size,
    extension,
    resourceType,
    userId,
}) => {
    const targetResourceType = resourceType === "image" ? "image" : "raw";

    const result = await uploadBufferToCloudinary(buffer, {
        folder: `pulsework/tasks/${userId}`,
        resource_type: targetResourceType,
    });

    return {
        originalName,
        publicId: result.public_id,
        secureUrl: result.secure_url,
        resourceType: result.resource_type === "image" ? "image" : "raw",
        format: result.format || extension || "",
        mimeType,
        size,
    };
};

const deleteCloudinaryAttachments = async (attachments = []) => {
    const targets = attachments.filter((att) => att?.publicId);

    const settled = await Promise.allSettled(
        targets.map((att) =>
            cloudinary.uploader.destroy(att.publicId, {
                resource_type: att.resourceType || "raw",
            })
        )
    );

    const failures = [];
    const successes = [];

    settled.forEach((outcome, index) => {
        if (outcome.status === "fulfilled") {
            successes.push(targets[index].publicId);
        } else {
            failures.push({
                publicId: targets[index].publicId,
                reason: outcome.reason?.message || outcome.reason,
            });
        }
    });

    return { successes, failures };
};


// --------------------------------------------------
// HELPER: Parse attachment IDs
// --------------------------------------------------

const parseIdList = (rawValue) => {
    if (!rawValue) return [];

    if (Array.isArray(rawValue)) {
        return rawValue
            .map((id) => String(id).trim())
            .filter(Boolean);
    }

    if (typeof rawValue === "string") {
        const trimmed = rawValue.trim();

        if (!trimmed) return [];

        try {
            const parsed = JSON.parse(trimmed);

            if (Array.isArray(parsed)) {
                return parsed
                    .map((id) => String(id).trim())
                    .filter(Boolean);
            }
        } catch {
            return trimmed
                .split(",")
                .map((id) => id.trim())
                .filter(Boolean);
        }

        return [trimmed];
    }

    return [];
};


// --------------------------------------------------
// HELPER: Upload attachments to Cloudinary
// --------------------------------------------------

const uploadFilesToCloudinary = async (files, userId) => {

    if (!files || files.length === 0) {
        return [];
    }

    logger.info("[CLOUDINARY] configuration check", {
        CLOUD_NAME: Boolean(process.env.CLOUDINARY_CLOUD_NAME?.trim()),
        API_KEY: Boolean(process.env.CLOUDINARY_API_KEY?.trim()),
        API_SECRET: Boolean(process.env.CLOUDINARY_API_SECRET?.trim()),
        configured: isCloudinaryConfigured(),
        fileCount: files.length,
    });

    if (!isCloudinaryConfigured()) {
        const err = new Error(
            "Cloudinary is not configured. Please set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
        );

        err.statusCode = 503;
        throw err;
    }

    const settled = await Promise.allSettled(
        files.map((file) =>
            uploadAttachmentBuffer({
                buffer: file.buffer,
                originalName: file.originalname,
                mimeType: file.normalizedMimeType || file.mimetype,
                size: file.size,
                extension: file.detectedExtension,
                resourceType: file.cloudinaryResourceType,
                userId,
            })
        )
    );

    const uploaded = [];
    const errors = [];

    settled.forEach((outcome) => {
        if (outcome.status === "fulfilled") {
            uploaded.push(outcome.value);
        } else {
            errors.push(outcome.reason);
        }
    });

    if (errors.length > 0) {

        if (uploaded.length > 0) {
            const rollback = await deleteCloudinaryAttachments(uploaded);

            if (rollback.failures.length > 0) {
                logger.error("Failed to roll back partial Cloudinary uploads", {
                    failures: rollback.failures,
                });
            }
        }

        const firstError = errors[0];

        const err = new Error(
            firstError?.message ||
            "Failed to upload attachment(s) to Cloudinary."
        );

        err.statusCode =
            firstError?.statusCode ||
            (firstError?.http_code === 499 ? 504 : 502);

        throw err;
    }

    return uploaded;
};


// --------------------------------------------------
// HELPER: Broadcast collaborative task event
// --------------------------------------------------

const broadcastTaskEvent = (req, workspaceId, event, payload) => {

    if (!workspaceId || !req.workspaceSockets?.broadcastEvent) {
        return;
    }

    try {

        req.workspaceSockets.broadcastEvent(
            String(workspaceId),
            event,
            payload
        );

    } catch (socketError) {

        logger.error("Failed to broadcast task event", {
            event,
            workspaceId: String(workspaceId),
            error: socketError.message,
            stack: socketError.stack,
        });
    }
};


// --------------------------------------------------
// HELPER: Get user's workspace IDs
// --------------------------------------------------

const getUserWorkspaceIds = async (userId) => {

    const memberships = await WorkspaceUserMap.find({
        userId,
    }).select("workspaceId");

    return memberships.map((membership) =>
        membership.workspaceId
    );
};


// --------------------------------------------------
// HELPER: Check whether user can modify/delete a task
// --------------------------------------------------

const canModifyTask = async (task, userId) => {

    // Personal tasks can only be modified or deleted by their creator.
    if (task.visibility === "personal") {
        return String(task.userId) === String(userId);
    }

    // Collaborative tasks can only be modified or deleted by workspace admins.
    if (task.visibility === "collaborate" && task.workspaceId) {

        const membership = await WorkspaceUserMap.findOne({
            userId,
            workspaceId: task.workspaceId,
        }).lean();

        return Boolean(membership && membership.role === "admin");
    }

    return false;
};


// --------------------------------------------------
// GET ALL TASKS
// Personal tasks + Collaborative workspace tasks
// --------------------------------------------------

router.get("/", async (req, res) => {

    try {

        const userId = req.user.userId;

        const workspaceIds = await getUserWorkspaceIds(userId);

        const tasks = await Task.find({
            $or: [
                {
                    userId,
                    visibility: "personal",
                },
                {
                    visibility: "collaborate",
                    workspaceId: {
                        $in: workspaceIds,
                    },
                },
            ],
        });

        logger.info("Fetched tasks", {
            userId,
            count: tasks.length,
        });

        return res.json(tasks);

    } catch (err) {

        logger.error("Failed to fetch tasks", {
            userId: req.user?.userId,
            error: err?.message,
            stack: err?.stack,
        });

        return res.status(500).json({
            message: "Failed to fetch tasks",
        });
    }
});


// --------------------------------------------------
// GET SINGLE TASK
// --------------------------------------------------

router.get("/:id", async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        logger.warn("Invalid task ID on fetch", {
            taskId: req.params.id,
            userId: req.user?.userId,
        });
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const workspaceIds = await getUserWorkspaceIds(userId);

        const task = await Task.findOne({
            _id: req.params.id,

            $or: [
                {
                    userId,
                    visibility: "personal",
                },
                {
                    visibility: "collaborate",
                    workspaceId: {
                        $in: workspaceIds,
                    },
                },
            ],
        });

        if (!task) {
            logger.warn("Task not found on fetch", {
                taskId: req.params.id,
                userId,
            });
            return res.status(404).json({
                message: "Task not found",
            });
        }

        logger.info("Fetched task", {
            taskId: String(task._id),
            userId,
        });

        return res.json(task);

    } catch (err) {

        logger.error("Failed to fetch task", {
            taskId: req.params.id,
            userId: req.user?.userId,
            error: err?.message,
            stack: err?.stack,
        });

        return res.status(500).json({
            message: "Failed to fetch task",
        });
    }
});


// --------------------------------------------------
// CREATE TASK
// --------------------------------------------------

router.post("/", parseTaskAttachments, async (req, res) => {

    const {
        title,
        description = "",
        status = "To do",
        owner,
        visibility = "personal",
        workspaceId,
    } = req.body || {};

    const userId = req.user.userId;

    try {

        // Validate visibility.
        if (!["personal", "collaborate"].includes(visibility)) {
            return res.status(400).json({
                message: "Invalid visibility value",
            });
        }

        let selectedWorkspaceId = null;

        // PERSONAL TASK
        if (visibility === "personal") {

            if (workspaceId) {
                return res.status(400).json({
                    message: "Personal tasks cannot belong to a workspace",
                });
            }

        }

        // COLLABORATIVE TASK
        if (visibility === "collaborate") {

            if (!workspaceId) {
                return res.status(400).json({
                    message: "Workspace is required for collaborative tasks",
                });
            }

            if (!mongoose.isValidObjectId(workspaceId)) {
                return res.status(400).json({
                    message: "Invalid workspace ID",
                });
            }

            // Check workspace membership and admin role.
            const membership = await WorkspaceUserMap.findOne({
                userId,
                workspaceId,
            }).lean();

            if (!membership) {
                return res.status(403).json({
                    message: "You are not a member of this workspace",
                });
            }

            if (membership.role !== "admin") {
                return res.status(403).json({
                    message: "Only workspace admins can create collaborative tasks",
                });
            }

            selectedWorkspaceId = workspaceId;
        }

        // Create task document.
        const taskDoc = new Task({
            title,
            description,
            status,
            owner,

            userId,

            visibility,
            workspaceId: selectedWorkspaceId,

            attachments: [],
        });

        // Validate before uploading attachments.
        await taskDoc.validate();

        let uploadedAttachments = [];

        try {

            uploadedAttachments = await uploadFilesToCloudinary(
                req.uploadedFiles,
                userId
            );

            taskDoc.attachments = uploadedAttachments;

            logger.info("[DB] saving task", {
                userId,
                attachmentCount: uploadedAttachments.length,
            });

            const createdTask = await taskDoc.save();

            logger.info("[DB] task saved", {
                taskId: String(createdTask._id),
                userId,
                visibility: createdTask.visibility,
                workspaceId: createdTask.workspaceId,
                attachmentCount: createdTask.attachments?.length ?? 0,
            });

            if (
                createdTask.visibility === "collaborate" &&
                createdTask.workspaceId
            ) {
                broadcastTaskEvent(
                    req,
                    createdTask.workspaceId,
                    "task_created",
                    {
                        task: createdTask,
                        workspaceId: String(createdTask.workspaceId),
                    }
                );
            }

            return res.status(201).json({
                message: "Task created successfully",
                task: createdTask,
            });

        } catch (err) {

            // Roll back uploaded attachments if task creation fails.
            if (uploadedAttachments.length > 0) {

                const rollback =
                    await deleteCloudinaryAttachments(uploadedAttachments);

                if (rollback.failures.length > 0) {
                    logger.error("Failed to roll back Cloudinary uploads", {
                        userId,
                        failures: rollback.failures,
                    });
                }
            }

            throw err;
        }

    } catch (err) {

        const statusCode =
            err.statusCode ||
            (err.name === "ValidationError" ? 400 : 500);

        logger.error("Failed to create task", {
            userId,
            statusCode,
            error: err?.message,
            stack: err?.stack,
        });

        return res.status(statusCode).json({
            message: err.message || "Failed to create task",
        });
    }
});


// --------------------------------------------------
// UPDATE TASK
// --------------------------------------------------

router.put("/:id", parseTaskAttachments, async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        const previousVisibility = task.visibility;
        const previousWorkspaceId = task.workspaceId
            ? String(task.workspaceId)
            : null;

        // Check whether the user is allowed to update this task.
        const canModify = await canModifyTask(task, userId);

        if (!canModify) {
            return res.status(403).json({
                message:
                    task.visibility === "collaborate"
                        ? "Only workspace admins can update collaborative tasks"
                        : "You do not have permission to update this task",
            });
        }

        const body = req.body || {};

        const allowedUpdateFields = [
            "title",
            "description",
            "status",
            "owner",
        ];

        allowedUpdateFields.forEach((field) => {

            if (
                Object.hasOwn(body, field) &&
                body[field] !== undefined
            ) {
                task[field] = body[field];
            }

        });

        // Update visibility if supplied.
        if (Object.hasOwn(body, "visibility")) {

            const newVisibility = body.visibility;

            if (!["personal", "collaborate"].includes(newVisibility)) {
                return res.status(400).json({
                    message: "Invalid visibility value",
                });
            }

            task.visibility = newVisibility;
        }

        // Handle workspace assignment.
        if (
            Object.hasOwn(body, "workspaceId") ||
            Object.hasOwn(body, "visibility")
        ) {

            if (task.visibility === "personal") {

                if (body.workspaceId) {
                    return res.status(400).json({
                        message: "Personal tasks cannot belong to a workspace",
                    });
                }

                task.workspaceId = null;

            } else {

                const newWorkspaceId = body.workspaceId || task.workspaceId;

                if (!newWorkspaceId) {
                    return res.status(400).json({
                        message: "Workspace is required for collaborative tasks",
                    });
                }

                if (!mongoose.isValidObjectId(newWorkspaceId)) {
                    return res.status(400).json({
                        message: "Invalid workspace ID",
                    });
                }

                const membership = await WorkspaceUserMap.findOne({
                    userId,
                    workspaceId: newWorkspaceId,
                }).lean();

                if (!membership) {
                    return res.status(403).json({
                        message: "You are not a member of this workspace",
                    });
                }

                if (membership.role !== "admin") {
                    return res.status(403).json({
                        message: "Only workspace admins can assign collaborative tasks",
                    });
                }

                task.workspaceId = newWorkspaceId;
            }
        }

        // Handle attachment removal.
        const idsToRemove = new Set(
            parseIdList(
                body.removeAttachmentIds ??
                body.removedAttachmentIds
            )
        );

        const attachmentsToRemove = task.attachments.filter((att) =>
            idsToRemove.has(String(att._id))
        );

        const remainingAttachments = task.attachments.filter(
            (att) => !idsToRemove.has(String(att._id))
        );

        // Validate attachment count.
        const newFiles = req.uploadedFiles || [];

        const maxFiles = getMaxAttachmentsPerTask();

        if (remainingAttachments.length + newFiles.length > maxFiles) {
            return res.status(400).json({
                message: `You can attach at most ${maxFiles} files per task.`,
            });
        }

        await task.validate();

        // Upload new attachments.
        const newlyUploaded = await uploadFilesToCloudinary(
            newFiles,
            userId
        );

        task.attachments = [
            ...remainingAttachments,
            ...newlyUploaded,
        ];

        let savedTask;

        try {

            savedTask = await task.save();

        } catch (saveErr) {

            if (newlyUploaded.length > 0) {

                const rollback =
                    await deleteCloudinaryAttachments(newlyUploaded);

                if (rollback.failures.length > 0) {
                    logger.error("Failed to roll back Cloudinary uploads", {
                        taskId: req.params.id,
                        userId,
                        failures: rollback.failures,
                    });
                }
            }

            throw saveErr;
        }

        // Delete removed Cloudinary attachments after successful save.
        if (attachmentsToRemove.length > 0) {

            const cleanup =
                await deleteCloudinaryAttachments(attachmentsToRemove);

            if (cleanup.failures.length > 0) {
                logger.error("Failed to delete removed Cloudinary attachments", {
                    taskId: String(savedTask._id),
                    userId,
                    failures: cleanup.failures,
                });
            }
        }

        const currentWorkspaceId = savedTask.workspaceId
            ? String(savedTask.workspaceId)
            : null;

        if (
            previousVisibility === "collaborate" &&
            previousWorkspaceId &&
            (
                savedTask.visibility !== "collaborate" ||
                currentWorkspaceId !== previousWorkspaceId
            )
        ) {
            broadcastTaskEvent(req, previousWorkspaceId, "task_deleted", {
                taskId: String(savedTask._id),
                workspaceId: previousWorkspaceId,
            });
        }

        if (savedTask.visibility === "collaborate" && currentWorkspaceId) {
            broadcastTaskEvent(req, currentWorkspaceId, "task_updated", {
                task: savedTask,
                workspaceId: currentWorkspaceId,
            });
        }

        logger.info("Task updated successfully", {
            taskId: String(savedTask._id),
            userId,
            visibility: savedTask.visibility,
        });

        return res.json({
            message: "Updated successfully",
            updatedTask: savedTask,
        });

    } catch (err) {

        const statusCode =
            err.statusCode ||
            (
                err.name === "ValidationError" ||
                err.name === "CastError"
                    ? 400
                    : 500
            );

        logger.error("Failed to update task", {
            taskId: req.params.id,
            userId: req.user?.userId,
            statusCode,
            error: err?.message,
            stack: err?.stack,
        });

        return res.status(statusCode).json({
            message: err.message || "Failed to update task",
        });
    }
});


// --------------------------------------------------
// DELETE TASK
// Personal: owner only | Collaborate: workspace admin
// --------------------------------------------------

router.delete("/:id", async (req, res) => {

    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    try {

        const userId = req.user.userId;

        const existingTask = await Task.findById(req.params.id);

        if (!existingTask) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        const canDelete = await canModifyTask(existingTask, userId);

        if (!canDelete) {
            return res.status(403).json({
                message:
                    existingTask.visibility === "collaborate"
                        ? "Only workspace admins can delete collaborative tasks"
                        : "You do not have permission to delete this task",
            });
        }

        const deletedTask = await Task.findByIdAndDelete(existingTask._id);

        if (!deletedTask) {
            return res.status(404).json({
                message: "Task not found",
            });
        }

        // Clean up Cloudinary attachments.
        if (deletedTask.attachments?.length > 0) {

            const cleanup =
                await deleteCloudinaryAttachments(
                    deletedTask.attachments
                );

            if (cleanup.failures.length > 0) {
                logger.error("Failed to delete Cloudinary attachments", {
                    taskId: String(deletedTask._id),
                    userId,
                    failures: cleanup.failures,
                });
            }
        }

        if (
            deletedTask.visibility === "collaborate" &&
            deletedTask.workspaceId
        ) {
            broadcastTaskEvent(
                req,
                deletedTask.workspaceId,
                "task_deleted",
                {
                    taskId: String(deletedTask._id),
                    workspaceId: String(deletedTask.workspaceId),
                }
            );
        }

        logger.info("Task deleted successfully", {
            taskId: String(deletedTask._id),
            userId,
        });

        return res.json({
            message: "Deleted successfully",
            DeletedTask: deletedTask,
        });

    } catch (err) {

        logger.error("Failed to delete task", {
            taskId: req.params.id,
            userId: req.user?.userId,
            error: err?.message,
            stack: err?.stack,
        });

        return res.status(500).json({
            message: err.message || "Failed to delete task",
        });
    }
});


export default router;
