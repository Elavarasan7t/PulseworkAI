
import requireAuth from "../../src/middlewares/auth.js";
import { jest, describe, test, beforeEach, expect } from "@jest/globals";
import jwt from "jsonwebtoken";

describe("Testing Authentication Requirement Middleware", () => {
    let req;
    let res;
    let next;

    const JWT_SECRET = "test-secret-for-jest";

    beforeEach(() => {
        process.env.JWT_SECRET = JWT_SECRET;

        req = {
            headers: {}
        };

        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
        };

        next = jest.fn();
    });

    test("Auth header is missing", () => {
        requireAuth(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
            message: "Login required"
        });
        expect(next).not.toHaveBeenCalled();
    });

    test("Auth token is invalid", () => {
        req.headers.authorization = "Bearer invalid-token";

        requireAuth(req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });

    test("Auth token is valid", () => {
        const token = jwt.sign(
            { userId: "123" },
            JWT_SECRET
        );

        req.headers.authorization = `Bearer ${token}`;

        requireAuth(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
    });
});
