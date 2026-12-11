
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

// --------------------------------------------------
// DNS CONFIGURATION
// --------------------------------------------------

dns.setServers(["1.1.1.1", "1.0.0.1"]);

// --------------------------------------------------
// ENVIRONMENT VALIDATION
// --------------------------------------------------

if (!process.env.JWT_SECRET) {
    logger.error("Missing required environment variable: JWT_SECRET");
    process.exit(1);
}

if (!process.env.GEMINI_API_KEY) {
    logger.error("Missing required environment variable: GEMINI_API_KEY");
    process.exit(1);
}

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGO_URL;

if (!MONGO_URI) {
    logger.error("Missing MongoDB connection string");
    process.exit(1);
}

// --------------------------------------------------
// EXPRESS AND HTTP SERVER
// --------------------------------------------------

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 3000;

// --------------------------------------------------
// CORS CONFIGURATION
// --------------------------------------------------

const allowedOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://pulsework-ai-dcyp.vercel.app",
    process.env.CLIENT_ORIGIN
].filter(Boolean);

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        logger.warn("Blocked CORS origin", { origin });

        return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    methods: [
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS"
    ],
    allowedHeaders: [
        "Content-Type",
        "Authorization"
    ]
};

// --------------------------------------------------
// SOCKET.IO CONFIGURATION
// --------------------------------------------------

const io = new Server(server, {
    cors: corsOptions
});

// --------------------------------------------------
// MIDDLEWARE
// --------------------------------------------------

app.use(cors(corsOptions));

app.use(express.json());

app.use(morgan("combined", {
    stream: {
        write: (message) => {
            logger.http(message.trim());
        }
    }
}));

app.use((req, res, next) => {
    logger.info("Incoming HTTP request", {
        method: req.method,
        path: req.originalUrl || req.path
    });

    next();
});

// --------------------------------------------------
// HEALTH CHECK
// --------------------------------------------------

app.get("/", (req, res) => {
    res.status(200).json({
        status: "OK",
        message: "PulseWorkAI backend is running"
    });
});

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "OK",
        message: "PulseWorkAI backend is running",
        database:
            mongoose.connection.readyState === 1
                ? "Connected"
                : "Disconnected"
    });
});

// --------------------------------------------------
// SOCKET AUTHENTICATION
// --------------------------------------------------

io.use(socketAuth);

// --------------------------------------------------
// WORKSPACE SOCKET FUNCTIONS
// --------------------------------------------------

const workspaceSockets = workspaceHandler(io);

// --------------------------------------------------
// SOCKET EVENT HANDLERS
// --------------------------------------------------

socketHandler(io, workspaceSockets);

// --------------------------------------------------
// EXPRESS ROUTES
// --------------------------------------------------

// Authentication
app.use("/api/auth", authRouter);

// Tasks
app.use(
    "/api/task",
    requireAuth,
    (req, res, next) => {
        req.workspaceSockets = workspaceSockets;
        next();
    },
    taskrouter
);

// Workspace
app.use(
    "/api/workspace",
    requireAuth,
    (req, res, next) => {
        req.workspaceSockets = workspaceSockets;
        next();
    },
    workspaceRouter
);

// AI
app.use(
    "/api/ai",
    requireAuth,
    aiRateLimiter,
    aiRouter
);

// --------------------------------------------------
// 404 HANDLER
// --------------------------------------------------

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API route not found",
        path: req.originalUrl
    });
});

// --------------------------------------------------
// ERROR HANDLER
// --------------------------------------------------

app.use((err, req, res, next) => {
    logger.error("Server error", {
        message: err.message,
        path: req.originalUrl
    });

    if (err.message.startsWith("CORS blocked origin")) {
        return res.status(403).json({
            success: false,
            message: "Origin not allowed by CORS"
        });
    }

    res.status(500).json({
        success: false,
        message: "Internal server error"
    });
});

// --------------------------------------------------
// DATABASE CONNECTION
// --------------------------------------------------

mongoose.connect(MONGO_URI)

    .then(() => {
        logger.info("MongoDB Connected");

        server.listen(PORT, "0.0.0.0", () => {
            logger.info("PulseWorkAI server started", {
                port: PORT,
                environment: process.env.NODE_ENV || "development"
            });
        });
    })

    .catch((error) => {
        logger.error("Could not start the application", {
            error: error.message,
            stack: error.stack
        });

        process.exit(1);
    });

// --------------------------------------------------
// GRACEFUL SHUTDOWN
// --------------------------------------------------

const shutdown = async () => {
    logger.info("Shutting down server");

    io.close();

    await mongoose.connection.close();

    process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
