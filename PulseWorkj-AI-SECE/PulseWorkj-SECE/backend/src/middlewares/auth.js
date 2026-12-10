import jwt from "jsonwebtoken";
import logger from "../config/logger.js";
const requireAuth = (req, res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
        logger.warn("Authentication failed: missing bearer token", {
            method: req.method,
            path: req.originalUrl || req.path,
        });
        return res.status(401).json({ message: "Login required" });
    }
    const token = header.split(" ")[1];
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET || 'some-random-long-string');
        next();
    } catch (err) {
        logger.warn("Authentication failed: invalid or expired token", {
            method: req.method,
            path: req.originalUrl || req.path,
            error: err?.message,
        });
        res.status(401).json({ message: "Invalid or expired token" });
    }
};
export default requireAuth;