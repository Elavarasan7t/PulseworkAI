import "./config/env.js";

import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import http from "http";
import dns from "node:dns";
import morgan from "morgan";

import { Server } from "socket.io";

import taskrouter from "./routes/tasks.js";
import authRouter from "./routes/auth.js";
import workspaceRouter from "./routes/workSpace.js";
import aiRouter from "./routes/ai.js";

import requireAuth from "./middlewares/auth.js";
import aiRateLimiter from "./middlewares/ratelimit.js";

import socketAuth from "./sockets/socketAuth.js";
import socketHandler from "./sockets/socketHandler.js";
import workspaceHandler from "./sockets/workspaceHandler.js";

import logger from "./config/logger.js";

// DNS configuration
dns.setServers(["1.1.1.1", "1.0.0.1"]);

// Required environment variable
if (!process.env.JWT_SECRET) {
    logger.error("Missing required environment variable: JWT_SECRET");
    console.error("Missing JWT_SECRET");
    process.exit(1);
}

// Express application
const app = express();
const server = http.createServer(app);

// Allowed frontend origins
const allowedOrigins = new Set([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://pulsework-ai-dcyp.vercel.app",
    process.env.CLIENT_ORIGIN,
].filter(Boolean));

// Match Vercel preview URLs for this project (e.g., https://pulsework-ai-dcyp-xxxx.vercel.app)
const vercelPreviewRegex = /^https:\/\/pulsework-ai-dcyp-[a-z0-9-]+\.vercel\.app$/;

// Shared CORS configuration
const corsOptions = {
    origin: (origin, callback) => {
        // Allow requests without an Origin header
        if (!origin) {
            return callback(null, true);
        }

        if (allowedOrigins.has(origin) || vercelPreviewRegex.test(origin)) {
            return callback(null, true);
        }

        console.error("CORS blocked origin:", origin);

        return callback(
            new Error(`Origin ${origin} is not allowed by CORS`)
        );
    },

    methods: [
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],

    allowedHeaders: [
        "Content-Type",
        "Authorization",
    ],

    credentials: true,
};

// Express middleware
app.use(cors(corsOptions));
app.use(express.json());

app.use(
    morgan("combined", {
        stream: {
            write: (message) => {
                logger.http(message.trim());
            },
        },
    })
);

app.use((req, res, next) => {
    logger.info("Incoming HTTP request", {
        method: req.method,
        path: req.originalUrl || req.path,
        origin: req.headers.origin,
    });

    next();
});

// Health check
app.get("/health", (req, res) => {
    res.status(200).json({
        status: "OK",
        message: "PulseWorks API is running",
        database:
            mongoose.connection.readyState === 1
                ? "Connected"
                : "Disconnected",
    });
});

// Socket.IO configuration
const io = new Server(server, {
    cors: corsOptions,
});

io.use(socketAuth);

const workspaceSockets = workspaceHandler(io);

socketHandler(io, workspaceSockets);

// Authentication routes
app.use("/api/auth", authRouter);

// Task routes
app.use(
    "/api/task",
    requireAuth,
    (req, res, next) => {
        req.workspaceSockets = workspaceSockets;
        next();
    },
    taskrouter
);

// AI routes
app.use(
    "/api/ai",
    requireAuth,
    aiRateLimiter,
    aiRouter
);

// Workspace routes
app.use(
    "/api/workspace",
    requireAuth,
    (req, res, next) => {
        req.workspaceSockets = workspaceSockets;
        next();
    },
    workspaceRouter
);

// Handle unknown API routes
app.use("/api", (req, res) => {
    res.status(404).json({
        message: "API route not found",
        path: req.originalUrl,
    });
});

// General error handler
app.use((err, req, res, next) => {
    logger.error("Application error", {
        error: err.message,
        path: req.originalUrl,
        stack: err.stack,
    });

    if (res.headersSent) {
        return next(err);
    }

    if (err.message?.includes("not allowed by CORS")) {
        return res.status(403).json({
            message: "CORS policy blocked this request",
        });
    }

    return res.status(500).json({
        message: "Internal server error",
    });
});

// MongoDB connection
const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGO_URL;

if (!MONGO_URI) {
    logger.error("Missing MONGO_URI environment variable");
    console.error("Missing MONGO_URI");
    process.exit(1);
}

// Start server after database connection
const PORT = process.env.PORT || 3000;

mongoose
    .connect(MONGO_URI)
    .then(() => {
        logger.info("MongoDB Connected");

        server.listen(PORT, "0.0.0.0", () => {
            logger.info(`API running on port ${PORT}`);
            console.log(`PulseWorks API running on port ${PORT}`);
        });
    })
    .catch((error) => {
        logger.error("Could not start the application", {
            error: error.message,
            stack: error.stack,
        });

        console.error(
            "Could not start the application:",
            error.message
        );

        process.exit(1);
    });

// Graceful shutdown
const shutdown = async (signal) => {
    logger.info(`${signal} received. Shutting down server...`);

    server.close(async () => {
        try {
            await mongoose.connection.close();
            logger.info("MongoDB connection closed");
            process.exit(0);
        } catch (error) {
            logger.error("Shutdown error", {
                error: error.message,
            });
            process.exit(1);
        }
    });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));