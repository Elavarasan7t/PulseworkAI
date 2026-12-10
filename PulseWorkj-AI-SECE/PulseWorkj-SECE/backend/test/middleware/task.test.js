
import "../../src/config/env.js";

import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import jwt from "jsonwebtoken";

import tasksRouter from "../../src/routes/tasks.js";
import requireAuth from "../../src/middlewares/auth.js";

import {
    beforeAll,
    afterAll,
    describe,
    test,
    expect
} from "@jest/globals";

const app = express();

app.use(express.json());
app.use("/api/tasks", requireAuth, tasksRouter);

const owner = "6b0d064d31044292849b0d94";

let token;
let taskId;

// DATABASE CONNECTION

beforeAll(async () => {
    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI is not defined");
    }

    if (!process.env.JWT_SECRET) {
        throw new Error("JWT_SECRET is not defined");
    }

    await mongoose.connect(process.env.MONGO_URI);

    token = jwt.sign(
        { userId: owner },
        process.env.JWT_SECRET
    );
});

afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }
});

// TASK API TESTS

describe("Test task based API calls/paths", () => {

    // CREATE TASK

    test("Should create a new task without error", async () => {
        const response = await request(app)
            .post("/api/tasks")
            .set("Authorization", `Bearer ${token}`)
            .send({
                title: "Task 1 from the test API",
                owner: owner
            });

        expect(response.status).toBe(201);
        expect(response.body.message).toBe("Task created successfully");
        expect(response.body.task.title).toBe("Task 1 from the test API");

        taskId = response.body.task._id;

        expect(taskId).toBeDefined();
    });

    test("Should return an error when task title is empty", async () => {
        const response = await request(app)
            .post("/api/tasks")
            .set("Authorization", `Bearer ${token}`)
            .send({
                title: "",
                owner: owner
            });

        expect(response.status).toBe(400);
    });

    test("Should return an error when task title is missing", async () => {
        const response = await request(app)
            .post("/api/tasks")
            .set("Authorization", `Bearer ${token}`)
            .send({
                owner: owner
            });

        expect(response.status).toBe(400);
    });

    test("Should return an error when auth header is missing", async () => {
        const response = await request(app)
            .post("/api/tasks")
            .send({
                title: "Task without authentication",
                owner: owner
            });

        expect(response.status).toBe(401);

        expect(response.body).toEqual({
            message: "Login required"
        });
    });

    // UPDATE TASK

    test("Should update an existing task successfully", async () => {
        expect(taskId).toBeDefined();

        const response = await request(app)
            .put(`/api/tasks/${taskId}`)
            .set("Authorization", `Bearer ${token}`)
            .send({
                title: "Updated Task",
                description: "Updated description"
            });

        expect(response.status).toBe(200);
        expect(response.body.message).toBe("Updated successfully");
        expect(response.body.updatedTask.title).toBe("Updated Task");
    });

    test("Should return an error for invalid task ID during update", async () => {
        const response = await request(app)
            .put("/api/tasks/invalid-id")
            .set("Authorization", `Bearer ${token}`)
            .send({
                title: "Updated Task"
            });

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("Invalid task ID");
    });

    // DELETE TASK

    test("Should delete an existing task successfully", async () => {
        expect(taskId).toBeDefined();

        const response = await request(app)
            .delete(`/api/tasks/${taskId}`)
            .set("Authorization", `Bearer ${token}`);

        expect(response.status).toBe(200);
        expect(response.body.message).toBe("Deleted successfully");
    });

    test("Should return an error for invalid task ID during deletion", async () => {
        const response = await request(app)
            .delete("/api/tasks/invalid-id")
            .set("Authorization", `Bearer ${token}`);

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("Invalid task ID");
    });

});
