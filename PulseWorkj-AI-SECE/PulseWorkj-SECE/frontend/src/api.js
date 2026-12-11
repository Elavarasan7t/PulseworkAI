
import axios from "axios";

const API_BASE_URL =
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV
        ? "http://localhost:3000/api"
        : "https://pulseworkai-2.onrender.com/api");

// Axios instance
const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        "Content-Type": "application/json",
    },
});

// Attach JWT token to requests
apiClient.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem("token");

        if (token) {
            config.headers = config.headers || {};
            config.headers.Authorization = `Bearer ${token}`;
        }

        return config;
    },
    (error) => Promise.reject(error)
);

// Authentication API
export const authApi = {
    login: async (credentials) => {
        const res = await apiClient.post("/auth/login", credentials);
        return res.data;
    },
    signup: async (userData) => {
        const res = await apiClient.post("/auth/signup", userData);
        return res.data;
    },
};

// Task API
export const taskApi = {
    getTasks: async () => {
        const res = await apiClient.get("/task");
        return Array.isArray(res.data)
            ? res.data
            : res.data?.tasks || [];
    },

    createTask: async (payload) => {
        const res = await apiClient.post("/task", payload);
        return res.data?.task || res.data;
    },

    updateTask: async (id, payload) => {
        const res = await apiClient.put(`/task/${id}`, payload);
        return (
            res.data?.updatedTask ||
            res.data?.task ||
            res.data
        );
    },

    deleteTask: async (id) => {
        const res = await apiClient.delete(`/task/${id}`);
        return res.data;
    },

    analyseTask: async (id, prompt) => {
        const trimmedPrompt =
            typeof prompt === "string" ? prompt.trim() : "";

        const payload = trimmedPrompt
            ? { prompt: trimmedPrompt }
            : {};

        const res = await apiClient.post(
            `/ai/analyse/${id}`,
            payload
        );

        return res.data;
    },
};

// Workspace API
export const workspaceApi = {
    getWorkspaces: async () => {
        const res = await apiClient.get("/workspace");

        return Array.isArray(res.data)
            ? res.data
            : res.data?.workspaces || [];
    },

    createWorkspace: async ({ name }) => {
        const res = await apiClient.post("/workspace", { name });
        return res.data?.workspace || res.data;
    },

    getWorkspaceMembers: async (workspaceId) => {
        const res = await apiClient.get(
            `/workspace/${workspaceId}/members`
        );

        return {
            workspaceId: res.data?.workspaceId || workspaceId,
            workspaceName: res.data?.workspaceName || "",
            currentUserRole:
                res.data?.currentUserRole || "member",
            members: Array.isArray(res.data)
                ? res.data
                : res.data?.members || [],
        };
    },

    addWorkspaceMember: async (workspaceId, { email }) => {
        const res = await apiClient.post(
            `/workspace/${workspaceId}`,
            { email }
        );

        return res.data;
    },
};

export default apiClient;
