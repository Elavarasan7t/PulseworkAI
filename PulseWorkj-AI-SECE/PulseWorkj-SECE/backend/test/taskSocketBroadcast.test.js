import assert from "node:assert/strict";
import http from "node:http";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    test
} from "@jest/globals";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { io as createSocketClient } from "socket.io-client";
import Task from "../src/models/Tasks.js";
import WorkspaceUserMap from "../src/models/wsUserMap.js";

const JWT_SECRET = "test-pulse-ai-jwt-secret";
const TEST_PORT = "3987";

const USER_A_ID = new mongoose.Types.ObjectId().toString(); // Workspace 1 admin
const USER_B_ID = new mongoose.Types.ObjectId().toString(); // Workspace 1 member
const USER_C_ID = new mongoose.Types.ObjectId().toString(); // Outsider (Workspace 2 admin)

const WORKSPACE_1_ID = new mongoose.Types.ObjectId().toString();
const WORKSPACE_2_ID = new mongoose.Types.ObjectId().toString();

const tokenA = jwt.sign({ userId: USER_A_ID, role: "member" }, JWT_SECRET);
const tokenB = jwt.sign({ userId: USER_B_ID, role: "member" }, JWT_SECRET);
const tokenC = jwt.sign({ userId: USER_C_ID, role: "member" }, JWT_SECRET);

// In-memory backing stores for Mongoose model stubs
const tasksStore = new Map();
const memberships = [
    { userId: USER_A_ID, workspaceId: WORKSPACE_1_ID, role: "admin" },
    { userId: USER_B_ID, workspaceId: WORKSPACE_1_ID, role: "member" },
    { userId: USER_C_ID, workspaceId: WORKSPACE_2_ID, role: "admin" },
];

const matchesId = (a, b) => String(a) === String(b);

const findMembership = (query = {}) =>
    memberships.find((m) => {
        if (query.userId && !matchesId(m.userId, query.userId)) return false;
        if (query.workspaceId && !matchesId(m.workspaceId, query.workspaceId)) {
            return false;
        }
        if (query.role && m.role !== query.role) return false;
        return true;
    }) || null;

let forceNextSaveError = null;
let capturedHttpServer = null;
let baseUrl = `http://127.0.0.1:${TEST_PORT}`;

const originalConnect = mongoose.connect;
const originalListen = http.Server.prototype.listen;
const originalTaskValidate = Task.prototype.validate;
const originalTaskSave = Task.prototype.save;
const originalTaskFindById = Task.findById;
const originalTaskFindByIdAndDelete = Task.findByIdAndDelete;
const originalWsMapFindOne = WorkspaceUserMap.findOne;
const originalWsMapFind = WorkspaceUserMap.find;

const waitForEvent = (socket, eventName, timeoutMs = 2000) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(eventName, onEvent);
            reject(new Error(`Timed out waiting for socket event: ${eventName}`));
        }, timeoutMs);

        const onEvent = (payload) => {
            clearTimeout(timer);
            resolve(payload);
        };

        socket.once(eventName, onEvent);
    });

const connectAuthenticatedClient = async (token, workspaceIdToJoin) => {
    const client = createSocketClient(baseUrl, {
        auth: { token },
        transports: ["websocket", "polling"],
        forceNew: true,
    });

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            client.close();
            reject(new Error("Timed out waiting for socket connect"));
        }, 3000);
        client.once("connect", () => {
            clearTimeout(timer);
            resolve();
        });
        client.once("connect_error", (err) => {
            clearTimeout(timer);
            client.close();
            reject(
                new Error(
                    `Socket connect_error: ${err.message} | desc=${err.description?.message || err.description || ""} | context=${JSON.stringify(err.context || {})}`
                )
            );
        });
    });

    if (workspaceIdToJoin) {
        const joinedPromise = waitForEvent(client, "workspace_joined");
        client.emit("join_workspace", workspaceIdToJoin);
        await joinedPromise;
    }

    return client;
};

const apiRequest = async (method, urlPath, token, body) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const data = await res.json();
    return { status: res.status, data };
};

describe("Backend Socket.IO Task Broadcasting Integration", () => {
    let clientA;
    let clientB;
    let clientC;

    beforeAll(async () => {
        process.env.JWT_SECRET = JWT_SECRET;
        process.env.GEMINI_API_KEY = "test-gemini-key";
        process.env.PORT = TEST_PORT;

        // Stub Mongoose connection and model operations
        mongoose.connect = async () => mongoose;

        WorkspaceUserMap.findOne = (query) => {
            const doc = findMembership(query);
            return {
                lean: async () => doc,
                then: (resolve, reject) =>
                    Promise.resolve(doc).then(resolve, reject),
            };
        };

        WorkspaceUserMap.find = (query) => {
            const rows = memberships.filter((m) =>
                query.userId ? matchesId(m.userId, query.userId) : true
            );
            return {
                select: async () => rows,
                then: (resolve, reject) =>
                    Promise.resolve(rows).then(resolve, reject),
            };
        };

        Task.prototype.validate = async function () {
            if (!this.title || !this.owner) {
                const err = new Error("Validation failed");
                err.name = "ValidationError";
                throw err;
            }
        };

        Task.prototype.save = async function () {
            if (forceNextSaveError) {
                const err = forceNextSaveError;
                forceNextSaveError = null;
                throw err;
            }
            const plain = {
                _id: this._id,
                title: this.title,
                description: this.description ?? "",
                status: this.status ?? "To do",
                owner: this.owner,
                userId: this.userId,
                visibility: this.visibility ?? "personal",
                workspaceId: this.workspaceId ?? null,
                attachments: this.attachments ?? [],
            };
            tasksStore.set(String(this._id), plain);
            return new Task(plain);
        };

        Task.findById = async (id) => {
            const stored = tasksStore.get(String(id));
            return stored ? new Task(stored) : null;
        };

        Task.findByIdAndDelete = async (id) => {
            const key = String(id);
            const stored = tasksStore.get(key);
            if (!stored) return null;
            tasksStore.delete(key);
            return new Task(stored);
        };

        let resolveListening;
        const listeningPromise = new Promise((resolve) => {
            resolveListening = resolve;
        });

        http.Server.prototype.listen = function (...args) {
            capturedHttpServer = this;
            const ret = originalListen.apply(this, args);
            this.once("listening", () => {
                resolveListening();
            });
            return ret;
        };

        await import("../src/server.js");
        await listeningPromise;

        clientA = await connectAuthenticatedClient(tokenA, WORKSPACE_1_ID);
        clientB = await connectAuthenticatedClient(tokenB, WORKSPACE_1_ID);
        clientC = await connectAuthenticatedClient(tokenC, WORKSPACE_2_ID);
    });

    beforeEach(() => {
        tasksStore.clear();
        forceNextSaveError = null;
    });

    afterAll(async () => {
        clientA?.close();
        clientB?.close();
        clientC?.close();

        if (capturedHttpServer) {
            capturedHttpServer.closeAllConnections?.();
            await new Promise((resolve) => capturedHttpServer.close(resolve));
        }

        mongoose.connect = originalConnect;
        http.Server.prototype.listen = originalListen;
        Task.prototype.validate = originalTaskValidate;
        Task.prototype.save = originalTaskSave;
        Task.findById = originalTaskFindById;
        Task.findByIdAndDelete = originalTaskFindByIdAndDelete;
        WorkspaceUserMap.findOne = originalWsMapFindOne;
        WorkspaceUserMap.find = originalWsMapFind;
    });

    test("1. User A creates a collaborative task and User B receives task_created (outsider does not)", async () => {
        const bEvents = [];
        const cEvents = [];
        const onB = (payload) => bEvents.push(payload);
        const onC = (payload) => cEvents.push(payload);
        clientB.on("task_created", onB);
        clientC.on("task_created", onC);

        const eventPromise = waitForEvent(clientB, "task_created");

        const res = await apiRequest("POST", "/api/task", tokenA, {
            title: "Build Socket Broadcast",
            description: "Sync tasks across members",
            status: "To do",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });

        assert.equal(res.status, 201);
        assert.equal(res.data.message, "Task created successfully");
        assert.equal(res.data.task.title, "Build Socket Broadcast");
        assert.equal(String(res.data.task.workspaceId), WORKSPACE_1_ID);

        const received = await eventPromise;
        await new Promise((r) => setTimeout(r, 80));

        clientB.off("task_created", onB);
        clientC.off("task_created", onC);

        assert.equal(bEvents.length, 1);
        assert.equal(received.workspaceId, WORKSPACE_1_ID);
        assert.equal(received.task._id, res.data.task._id);
        assert.equal(received.task.title, "Build Socket Broadcast");
        assert.equal("passwordhash" in received.task, false);
        assert.equal("email" in received.task, false);
        assert.equal(cEvents.length, 0);
    });

    test("2. User A updates a collaborative task and User B receives task_updated", async () => {
        const created = await apiRequest("POST", "/api/task", tokenA, {
            title: "Initial Task",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        const taskId = created.data.task._id;

        const cEvents = [];
        const onC = (payload) => cEvents.push(payload);
        clientC.on("task_updated", onC);

        const eventPromise = waitForEvent(clientB, "task_updated");

        const res = await apiRequest("PUT", `/api/task/${taskId}`, tokenA, {
            title: "Updated Task Title",
            status: "Doing",
        });

        assert.equal(res.status, 200);
        assert.equal(res.data.message, "Updated successfully");
        assert.equal(res.data.updatedTask.title, "Updated Task Title");
        assert.equal(res.data.updatedTask.status, "Doing");

        const received = await eventPromise;
        await new Promise((r) => setTimeout(r, 80));
        clientC.off("task_updated", onC);

        assert.equal(received.workspaceId, WORKSPACE_1_ID);
        assert.equal(received.task._id, taskId);
        assert.equal(received.task.title, "Updated Task Title");
        assert.equal(received.task.status, "Doing");
        assert.equal(cEvents.length, 0);
    });

    test("3. User A deletes a collaborative task and User B receives task_deleted", async () => {
        const created = await apiRequest("POST", "/api/task", tokenA, {
            title: "Task To Delete",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        const taskId = created.data.task._id;

        const cEvents = [];
        const onC = (payload) => cEvents.push(payload);
        clientC.on("task_deleted", onC);

        const eventPromise = waitForEvent(clientB, "task_deleted");

        const res = await apiRequest("DELETE", `/api/task/${taskId}`, tokenA);

        assert.equal(res.status, 200);
        assert.equal(res.data.message, "Deleted successfully");
        assert.equal(res.data.DeletedTask._id, taskId);

        const received = await eventPromise;
        await new Promise((r) => setTimeout(r, 80));
        clientC.off("task_deleted", onC);

        assert.equal(received.workspaceId, WORKSPACE_1_ID);
        assert.equal(received.taskId, taskId);
        assert.equal(cEvents.length, 0);
    });

    test("4. Personal task operations do not generate workspace broadcasts", async () => {
        const receivedEvents = [];
        const record = (event) => (payload) =>
            receivedEvents.push({ event, payload });

        for (const ev of ["task_created", "task_updated", "task_deleted"]) {
            clientA.on(ev, record(ev));
            clientB.on(ev, record(ev));
            clientC.on(ev, record(ev));
        }

        const createRes = await apiRequest("POST", "/api/task", tokenA, {
            title: "Personal Note",
            owner: "User A",
            visibility: "personal",
        });
        assert.equal(createRes.status, 201);
        const personalId = createRes.data.task._id;

        const updateRes = await apiRequest(
            "PUT",
            `/api/task/${personalId}`,
            tokenA,
            { status: "Done" }
        );
        assert.equal(updateRes.status, 200);

        const deleteRes = await apiRequest(
            "DELETE",
            `/api/task/${personalId}`,
            tokenA
        );
        assert.equal(deleteRes.status, 200);

        await new Promise((r) => setTimeout(r, 100));

        assert.equal(receivedEvents.length, 0);
    });

    test("5. Unauthorized operations, failed DB saves, and spoofed client events do not generate broadcasts", async () => {
        const created = await apiRequest("POST", "/api/task", tokenA, {
            title: "Protected Task",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        const taskId = created.data.task._id;

        // Clear any buffered listener side-effects before tracking unauthorized events
        const unexpectedEvents = [];
        const track = (event) => (payload) =>
            unexpectedEvents.push({ event, payload });
        const listeners = ["task_created", "task_updated", "task_deleted"].map(
            (ev) => {
                const fn = track(ev);
                clientA.on(ev, fn);
                clientB.on(ev, fn);
                clientC.on(ev, fn);
                return { ev, fn };
            }
        );

        // Non-admin member B cannot create, update, or delete collaborative tasks
        const memberCreate = await apiRequest("POST", "/api/task", tokenB, {
            title: "Member Attempt",
            owner: "User B",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        assert.equal(memberCreate.status, 403);

        const memberUpdate = await apiRequest(
            "PUT",
            `/api/task/${taskId}`,
            tokenB,
            { title: "Hacked" }
        );
        assert.equal(memberUpdate.status, 403);

        const memberDelete = await apiRequest(
            "DELETE",
            `/api/task/${taskId}`,
            tokenB
        );
        assert.equal(memberDelete.status, 403);

        // Outsider C cannot create task in Workspace 1
        const outsiderCreate = await apiRequest("POST", "/api/task", tokenC, {
            title: "Outsider Attempt",
            owner: "User C",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        assert.equal(outsiderCreate.status, 403);

        // Outsider C cannot join Workspace 1 room via socket
        const joinErrPromise = waitForEvent(clientC, "workspace_error");
        clientC.emit("join_workspace", WORKSPACE_1_ID);
        const joinErr = await joinErrPromise;
        assert.match(joinErr.message, /not a member/i);

        // Failed DB save must not broadcast
        forceNextSaveError = new Error("Simulated DB failure");
        const failedSaveRes = await apiRequest("POST", "/api/task", tokenA, {
            title: "DB Failure Task",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        assert.equal(failedSaveRes.status, 500);

        // Client cannot spoof task_created / task_updated / task_deleted via workspace_broadcast
        for (const spoofedEvent of ["task_created", "task_updated", "task_deleted"]) {
            const spoofErrPromise = waitForEvent(clientB, "workspace_error");
            clientB.emit("workspace_broadcast", {
                workspaceId: WORKSPACE_1_ID,
                event: spoofedEvent,
                payload: { task: { title: "Spoofed" }, workspaceId: WORKSPACE_1_ID },
            });
            const spoofErr = await spoofErrPromise;
            assert.match(spoofErr.message, /only be broadcast by the server/i);
        }

        // Unauthenticated HTTP request returns 401 and generates no broadcast
        const unauthRes = await fetch(`${baseUrl}/api/task`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: "Unauth Task",
                owner: "Anon",
                visibility: "collaborate",
                workspaceId: WORKSPACE_1_ID,
            }),
        });
        assert.equal(unauthRes.status, 401);

        // Unauthenticated Socket.IO connection is rejected
        await assert.rejects(
            () => connectAuthenticatedClient("", null),
            /Not authenticated/i
        );

        await new Promise((r) => setTimeout(r, 100));

        for (const { ev, fn } of listeners) {
            clientA.off(ev, fn);
            clientB.off(ev, fn);
            clientC.off(ev, fn);
        }

        assert.equal(unexpectedEvents.length, 0);
    });

    test("6. Non-task workspace broadcasts still work and converting a collaborative task to personal does not leak personal data", async () => {
        // Regular non-CRUD workspace_broadcast still succeeds
        const pingPromise = waitForEvent(clientA, "workspace_ping");
        clientB.emit("workspace_broadcast", {
            workspaceId: WORKSPACE_1_ID,
            event: "workspace_ping",
            payload: { note: "hello" },
        });
        const pingPayload = await pingPromise;
        assert.equal(pingPayload.note, "hello");
        assert.equal(pingPayload.sender, USER_B_ID);

        // Create collaborative task then convert to personal
        const created = await apiRequest("POST", "/api/task", tokenA, {
            title: "Convertible Task",
            owner: "User A",
            visibility: "collaborate",
            workspaceId: WORKSPACE_1_ID,
        });
        const taskId = created.data.task._id;

        const updatedEvents = [];
        const onUpdated = (payload) => updatedEvents.push(payload);
        clientB.on("task_updated", onUpdated);

        const deletedPromise = waitForEvent(clientB, "task_deleted");
        const convertRes = await apiRequest("PUT", `/api/task/${taskId}`, tokenA, {
            visibility: "personal",
            workspaceId: null,
        });
        assert.equal(convertRes.status, 200);
        assert.equal(convertRes.data.updatedTask.visibility, "personal");

        const deletedEvent = await deletedPromise;
        await new Promise((r) => setTimeout(r, 80));
        clientB.off("task_updated", onUpdated);

        assert.equal(deletedEvent.taskId, taskId);
        assert.equal(deletedEvent.workspaceId, WORKSPACE_1_ID);
        assert.equal(updatedEvents.length, 0);
    });
});

