import { useCallback, useEffect, useState } from "react";
import {
    BrowserRouter,
    Navigate,
    Route,
    Routes,
    useLocation,
    useNavigate,
} from "react-router-dom";
import { workspaceApi } from "./api";
import Card from "./components/Card";
import Collaborate from "./components/Collaborate";
import Login from "./components/Login";
import Signup from "./components/Signup";
import Sidebar from "./components/Sidebar";
import "./components/Sidebar.css";
import Users from "./components/Users";
import WorkspaceDashboard from "./components/WorkspaceDashboard";

const ProtectedRoute = ({ isProtected, children }) => {
    if (!isProtected) {
        return <Navigate to="/login" replace />;
    }
    return children;
};

const ProtectedLayout = ({ onLogout }) => {
    const location = useLocation();
    const navigate = useNavigate();

    const [workspaces, setWorkspaces] = useState([]);
    const [workspacesLoading, setWorkspacesLoading] = useState(true);
    const [workspacesError, setWorkspacesError] = useState("");

    const fetchWorkspaces = useCallback(
        (isCancelled = () => false) => {
            workspaceApi
                .getWorkspaces()
                .then((list) => {
                    if (!isCancelled()) {
                        setWorkspaces(list);
                        setWorkspacesError("");
                    }
                })
                .catch((err) => {
                    if (isCancelled()) return;
                    console.error(err);
                    if (err.response?.status === 401) {
                        onLogout();
                        return;
                    }
                    setWorkspacesError(
                        err.response?.data?.message ||
                            "Failed to load workspaces."
                    );
                })
                .finally(() => {
                    if (!isCancelled()) {
                        setWorkspacesLoading(false);
                    }
                });
        },
        [onLogout]
    );

    const refreshWorkspaces = useCallback(() => {
        setWorkspacesLoading(true);
        fetchWorkspaces();
    }, [fetchWorkspaces]);

    useEffect(() => {
        let cancelled = false;
        fetchWorkspaces(() => cancelled);
        return () => {
            cancelled = true;
        };
    }, [fetchWorkspaces]);

    const handleCreateWorkspace = async (name) => {
        try {
            const created = await workspaceApi.createWorkspace({ name });
            refreshWorkspaces();
            return created;
        } catch (err) {
            if (err.response?.status === 401) {
                onLogout();
            }
            throw err;
        }
    };

    const workspaceMatch = location.pathname.match(
        /^\/tasks\/collaborate\/([^/]+)/
    );
    const activeWorkspaceId = workspaceMatch ? workspaceMatch[1] : "";

    let activeSection = "personal";
    if (location.pathname === "/users") {
        activeSection = "users";
    } else if (activeWorkspaceId) {
        activeSection = "workspace";
    } else if (location.pathname === "/tasks/collaborate") {
        activeSection = "collaborate";
    }

    return (
        <div className="app-shell">
            <header className="top-bar">
                <h2 className="brand-title">Pulse Works</h2>
            </header>

            <div className="app-body">
                <Sidebar
                    activeSection={activeSection}
                    activeWorkspaceId={activeWorkspaceId}
                    workspaces={workspaces}
                    onSelectPath={(path) => navigate(path)}
                    onLogout={onLogout}
                />
                <main className="main-content">
                    <Routes>
                        <Route
                            path="/tasks"
                            element={<Navigate to="/tasks/personal" replace />}
                        />
                        <Route
                            path="/tasks/personal"
                            element={
                                <Card
                                    mode="personal"
                                    workspaces={workspaces}
                                    canManageTasks
                                    onTasksChanged={refreshWorkspaces}
                                    onUnauthorized={onLogout}
                                />
                            }
                        />
                        <Route
                            path="/tasks/collaborate"
                            element={
                                <Collaborate
                                    workspaces={workspaces}
                                    loading={workspacesLoading}
                                    error={workspacesError}
                                    onCreateWorkspace={handleCreateWorkspace}
                                />
                            }
                        />
                        <Route
                            path="/tasks/collaborate/:workspaceId"
                            element={
                                <WorkspaceDashboard
                                    key={activeWorkspaceId}
                                    workspaces={workspaces}
                                    onWorkspacesChanged={refreshWorkspaces}
                                    onUnauthorized={onLogout}
                                />
                            }
                        />
                        <Route path="/users" element={<Users />} />
                        <Route
                            path="*"
                            element={<Navigate to="/tasks/personal" replace />}
                        />
                    </Routes>
                </main>
            </div>
        </div>
    );
};

const AppRoutes = () => {
    const navigate = useNavigate();
    const [isProtected, setIsProtected] = useState(() => {
        const token = localStorage.getItem("token");
        return (
            localStorage.getItem("protected") === "true" &&
            Boolean(token && token !== "undefined" && token !== "null")
        );
    });

    const handleLogin = ({ token, user }) => {
        localStorage.setItem("token", token);
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("protected", "true");
        setIsProtected(true);
        navigate("/tasks/personal", { replace: true });
    };

    const handleLogout = useCallback(() => {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        localStorage.removeItem("protected");
        localStorage.removeItem("isLoggedIn");
        setIsProtected(false);
        navigate("/login", { replace: true });
    }, [navigate]);

    return (
        <Routes>
            <Route
                path="/login"
                element={
                    isProtected ? (
                        <Navigate to="/tasks/personal" replace />
                    ) : (
                        <Login onLogin={handleLogin} />
                    )
                }
            />
            <Route
                path="/signup"
                element={
                    isProtected ? (
                        <Navigate to="/tasks/personal" replace />
                    ) : (
                        <Signup />
                    )
                }
            />
            <Route
                path="/*"
                element={
                    <ProtectedRoute isProtected={isProtected}>
                        <ProtectedLayout onLogout={handleLogout} />
                    </ProtectedRoute>
                }
            />
        </Routes>
    );
};

const App = () => {
    return (
        <BrowserRouter>
            <AppRoutes />
        </BrowserRouter>
    );
};

export default App;
