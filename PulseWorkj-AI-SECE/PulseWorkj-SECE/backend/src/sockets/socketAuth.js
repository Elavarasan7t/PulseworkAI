import jwt from "jsonwebtoken";
import logger from "../config/logger.js";

const socketAuth = (socket, next) => {

    const authHeader = socket.handshake.headers.authorization;

    const token =
        socket.handshake.auth?.token ||
        (authHeader?.startsWith("Bearer ")
            ? authHeader.substring(7)
            : authHeader);

    if (!token) {
        logger.warn("Socket authentication failed: missing token", {
            socketId: socket.id,
        });
        return next(new Error("Not authenticated"));
    }

    try {
        socket.user = jwt.verify(token, process.env.JWT_SECRET);
        logger.info("Socket authenticated", {
            userId: socket.user.userId,
            socketId: socket.id,
        });
        next();
    } catch (error) {
        logger.error("JWT verification failed for socket", {
            socketId: socket.id,
            error: error.message,
        });
        next(new Error("Invalid or expired token"));
    }
};

export default socketAuth;