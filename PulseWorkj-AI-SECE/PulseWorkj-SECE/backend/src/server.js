
import "./config/env.js";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import http from "http";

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
import winston from "winston";
import { write } from "fs";
import morgan from "morgan";
import dns from 'node:dns';

dns.setServers(['1.1.1.1', '1.0.0.1']);

if (!process.env.JWT_SECRET) {

    logger.error("Missing required environment variable: JWT_SECRET");
    console.error("Missing required environment variable: JWT_SECRET");

    process.exit(1);

}


const app = express();

const server = http.createServer(app);

const allowedOrigins = new Set(
    [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        process.env.CLIENT_ORIGIN,
    ].filter(Boolean)
);

const corsOrigin = (origin, callback) => {
    if (
        !origin ||
        allowedOrigins.has(origin) ||
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
    ) {
        return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
};

const io = new Server(server, {
    cors: {
        origin: corsOrigin,
        methods: ["GET", "POST", "PUT", "DELETE"]
    }
});


const PORT = process.env.PORT || 3000;

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGO_URL ||
    "mongodb://127.0.0.1:27017/PulseAI";


// --------------------------------------------------
// MIDDLEWARE
// --------------------------------------------------

app.use(express.json());

app.use(cors({
    origin: corsOrigin
}));


app.use((req, res, next) => {

    logger.info("Incoming HTTP request", {
        method: req.method,
        path: req.originalUrl || req.path,
    });

    next();

});


// --------------------------------------------------
// SOCKET.IO CONFIGURATION
// --------------------------------------------------

// 1. Authenticate Socket.IO connections
io.use(socketAuth);


// 2. Create shared workspace socket functions
const workspaceSockets = workspaceHandler(io);

app.use(
    morgan("combined", {
        stream: {
            write: (message) => {
                logger.http(message.trim());
            }
        }
    })
);

// 3. Register Socket.IO event handlers
socketHandler(io, workspaceSockets);


// --------------------------------------------------
// EXPRESS ROUTES
// --------------------------------------------------

// Pass workspace socket functions to task routes
app.use(
    "/api/task",
    requireAuth,
    (req, res, next) => {

        req.workspaceSockets = workspaceSockets;

        next();

    },
    taskrouter
);

app.use("/api/auth", authRouter);

app.use("/api/ai", requireAuth, aiRateLimiter, aiRouter);


// Pass workspace socket functions to workspace routes
app.use(
    "/api/workspace",
    requireAuth,
    (req, res, next) => {

        req.workspaceSockets = workspaceSockets;

        next();

    },
    workspaceRouter
);


// --------------------------------------------------
// DATABASE CONNECTION AND SERVER START
// --------------------------------------------------

mongoose.connect(MONGO_URI)

    .then(() => {

        logger.info("Database Connected");

        server.listen(PORT, () => {

            logger.info(`API running at http://localhost:${PORT}`, { port: PORT });

        });

    })

    .catch((error) => {

        logger.error("Could not start the application", {
            error: error?.message,
            stack: error?.stack,
        });
        console.error(
            "Could not start the application:",
            error.message
        );

        process.exit(1);

    });