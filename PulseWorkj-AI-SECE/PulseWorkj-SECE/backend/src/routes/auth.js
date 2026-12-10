import { Router } from "express";
import bcrypt from "bcrypt";
import User from "../models/User.js";
import jwt from "jsonwebtoken";
import logger from "../config/logger.js";

const router = Router();

const sanitizeUser = (user) => ({
    _id: user._id,
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
});

router.post("/signup", async (req, res) => {
    try {
        const { name, email, password } = req.body || {};
        const trimmedName = typeof name === "string" ? name.trim() : "";
        const normalizedEmail =
            typeof email === "string" ? email.trim().toLowerCase() : "";

        if (!trimmedName || !normalizedEmail || typeof password !== "string" || !password) {
            logger.warn("Signup validation failed: missing required fields", {
                email: normalizedEmail,
            });
            return res.status(400).json({ message: "Name, email and password are required" });
        }
        if (password.length < 8) {
            logger.warn("Signup validation failed: password too short", {
                email: normalizedEmail,
            });
            return res.status(400).json({ message: "Password must be at least 8 characters long" });
        }

        const existingUser = await User.findOne({ email: normalizedEmail }).select("_id").lean();
        if (existingUser) {
            logger.warn("Signup failed: email already exists", {
                email: normalizedEmail,
            });
            return res.status(409).json({ message: "An account with this email already exists" });
        }

        const passwordhash = await bcrypt.hash(password, 10);
        const user = await User.create({
            name: trimmedName,
            email: normalizedEmail,
            passwordhash,
        });

        logger.info("User signed up successfully", {
            userId: String(user._id),
            email: user.email,
        });

        return res.status(201).json({
            message: "Account created",
            user: sanitizeUser(user),
        });
    } catch (err) {
        if (err?.code === 11000) {
            logger.warn("Signup failed: duplicate email conflict", {
                email: req.body?.email,
            });
            return res.status(409).json({ message: "An account with this email already exists" });
        }
        if (err?.name === "ValidationError") {
            logger.warn("Signup validation error", {
                error: err.message,
            });
            return res.status(400).json({ message: err.message });
        }
        logger.error("Signup error", {
            error: err?.message,
            stack: err?.stack,
        });
        return res.status(500).json({ message: "Failed to create account" });
    }
});

router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body || {};
        const normalizedEmail =
            typeof email === "string" ? email.trim().toLowerCase() : "";

        if (!normalizedEmail || typeof password !== "string" || !password) {
            logger.warn("Login validation failed: missing email or password", {
                email: normalizedEmail,
            });
            return res.status(400).json({ message: "Email and password are required" });
        }

        const user = await User.findOne({ email: normalizedEmail });
        if (!user || !user.passwordhash) {
            logger.warn("Login failed: user not found", {
                email: normalizedEmail,
            });
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const isMatch = await bcrypt.compare(password, user.passwordhash);
        if (!isMatch) {
            logger.warn("Login failed: invalid password", {
                userId: String(user._id),
                email: normalizedEmail,
            });
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const token = jwt.sign(
            {
                userId: user.id,
                role: user.role,
            },
            process.env.JWT_SECRET || "some-random-long-string",
            { expiresIn: "1d" }
        );

        logger.info("User logged in successfully", {
            userId: String(user._id),
            email: user.email,
        });

        return res.json({ token, user: sanitizeUser(user) });
    } catch (err) {
        logger.error("Login error", {
            error: err?.message,
            stack: err?.stack,
        });
        return res.status(500).json({ message: "Login failed. Please try again." });
    }
});

export default router;