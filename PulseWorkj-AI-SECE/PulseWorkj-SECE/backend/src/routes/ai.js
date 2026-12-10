import { Router } from "express";
import mongoose from "mongoose";
import { generateContent } from "../ai/gemini-test.js";
import Task from "../models/Tasks.js";
import WorkspaceUserMap from "../models/wsUserMap.js";
import logger from "../config/logger.js";

const router = Router();

router.post("/analyse/:taskId", async (req, res) => {
    const { taskId } = req.params;

    if (!taskId || !mongoose.Types.ObjectId.isValid(taskId)) {
        logger.warn("AI analysis rejected: invalid task ID", {
            taskId,
            userId: req.user?.userId,
        });
        return res.status(400).json({
            message: "Invalid task ID",
        });
    }

    const rawPrompt = req.body?.prompt;
    if (rawPrompt !== undefined && rawPrompt !== null && typeof rawPrompt !== "string") {
        logger.warn("AI analysis rejected: prompt must be a string", {
            taskId,
            userId: req.user?.userId,
        });
        return res.status(400).json({
            message: "Prompt must be a string",
        });
    }

    const customPrompt = typeof rawPrompt === "string" ? rawPrompt.trim() : "";

    try {
        const task = await Task.findById(taskId).lean();

        if (!task) {
            logger.warn("AI analysis: task not found", {
                taskId,
                userId: req.user?.userId,
            });
            return res.status(404).json({
                message: "Task not found",
            });
        }

        let hasAccess = false;
        if (task.visibility === "personal") {
            hasAccess = String(task.userId) === String(req.user.userId);
        } else if (task.visibility === "collaborate" && task.workspaceId) {
            const membership = await WorkspaceUserMap.findOne({
                userId: req.user.userId,
                workspaceId: task.workspaceId,
            }).lean();
            hasAccess = Boolean(membership);
        }

        if (!hasAccess) {
            logger.warn("AI analysis forbidden: user lacks access", {
                taskId,
                userId: req.user?.userId,
            });
            return res.status(403).json({
                message: "You do not have permission to analyse this task",
            });
        }

        const description = task.description?.trim();

        if (!description) {
            logger.warn("AI analysis rejected: task description is empty", {
                taskId,
                userId: req.user?.userId,
            });
            return res.status(400).json({
                message: "Task description is empty",
            });
        }

        const prompt = customPrompt
            ? `Task description:\n${description}\n\nUser request:\n${customPrompt}\n\nRespond clearly based on the task description above.`
            : `
Analyse the following task:

${description}

Provide useful analysis and suggestions for completing this task.
`;

        const reply = await generateContent(prompt);

        logger.info("AI task analysis completed", {
            taskId: String(task._id),
            userId: req.user?.userId,
            hasCustomPrompt: Boolean(customPrompt),
        });

        return res.json({
            taskId: task._id,
            task: description,
            response: reply,
        });
    } catch (err) {
        logger.error("AI task analysis error", {
            taskId,
            userId: req.user?.userId,
            error: err?.message,
            stack: err?.stack,
        });

        if (err?.name === "CastError") {
            return res.status(400).json({
                message: "Invalid task ID",
            });
        }

        return res.status(500).json({
            message: "Failed to analyse task. Please try again later.",
        });
    }
});

export default router;