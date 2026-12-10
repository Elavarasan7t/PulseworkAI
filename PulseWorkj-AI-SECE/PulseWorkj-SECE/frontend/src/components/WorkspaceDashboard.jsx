import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { workspaceApi } from "../api";
import AddMemberModal from "./AddMemberModal";
import Card from "./Card";
import "./Card.css";

const WorkspaceDashboard = ({
    workspaces = [],
    onWorkspacesChanged,
    onUnauthorized,
}) => {
    const { workspaceId } = useParams();
    const navigate = useNavigate();

    const [activeTab, setActiveTab] = useState("tasks");
    const [workspaceName, setWorkspaceName] = useState("");
    const [currentUserRole, setCurrentUserRole] = useState("member");
    const [members, setMembers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [successMessage, setSuccessMessage] = useState("");
    const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);

    const fetchWorkspaceDetails = useCallback(
        (isCancelled = () => false) => {
            if (!workspaceId) return;

            workspaceApi
                .getWorkspaceMembers(workspaceId)
                .then((data) => {
                    if (!isCancelled()) {
                        setWorkspaceName(data.workspaceName || "Workspace");
                        setCurrentUserRole(data.currentUserRole || "member");
                        setMembers(data.members || []);
                        setError("");
                    }
                })
                .catch((err) => {
                    if (isCancelled()) return;
                    console.error(err);
                    if (err.response?.status === 401 && onUnauthorized) {
                        onUnauthorized();
                        return;
                    }
                    setError(
                        err.response?.data?.message ||
                            "Failed to load workspace details."
                    );
                })
                .finally(() => {
                    if (!isCancelled()) {
                        setLoading(false);
                    }
                });
        },
        [workspaceId, onUnauthorized]
    );

    useEffect(() => {
        let cancelled = false;
        fetchWorkspaceDetails(() => cancelled);
        return () => {
            cancelled = true;
        };
    }, [fetchWorkspaceDetails]);

    const handleAddMember = async (email) => {
        try {
            const res = await workspaceApi.addWorkspaceMember(workspaceId, {
                email,
            });
            setSuccessMessage(
                res?.message || `${email} added to workspace successfully.`
            );
            fetchWorkspaceDetails();
            onWorkspacesChanged?.();
        } catch (err) {
            if (err.response?.status === 401 && onUnauthorized) {
                onUnauthorized();
            }
            throw err;
        }
    };

    const isAdmin = currentUserRole === "admin";
    const fallbackWorkspace = workspaces.find(
        (ws) => String(ws._id || ws.workspaceId) === String(workspaceId)
    );
    const displayName = workspaceName || fallbackWorkspace?.name || "Workspace";

    if (loading) {
        return (
            <section className="tasks-container">
                <button
                    type="button"
                    className="workspace-back-btn"
                    onClick={() => navigate("/tasks/collaborate")}
                >
                    ← All Workspaces
                </button>
                <p className="task-message">Loading workspaces...</p>
            </section>
        );
    }

    if (error) {
        return (
            <section className="tasks-container">
                <button
                    type="button"
                    className="workspace-back-btn"
                    onClick={() => navigate("/tasks/collaborate")}
                >
                    ← All Workspaces
                </button>
                <p className="task-error">{error}</p>
            </section>
        );
    }

    return (
        <section className="tasks-container">
            <button
                type="button"
                className="workspace-back-btn"
                onClick={() => navigate("/tasks/collaborate")}
            >
                ← All Workspaces
            </button>

            <div className="tasks-header">
                <div className="workspace-title-group">
                    <h1>{displayName}</h1>
                    <span className={`workspace-role-badge ${currentUserRole}`}>
                        {isAdmin ? "Admin" : "Member"}
                    </span>
                </div>

                {isAdmin && activeTab === "members" && (
                    <button
                        type="button"
                        className="add-task-btn"
                        onClick={() => {
                            setSuccessMessage("");
                            setIsAddMemberOpen(true);
                        }}
                    >
                        + Add Member
                    </button>
                )}
            </div>

            <div className="workspace-tabs">
                <button
                    type="button"
                    className={`workspace-tab-btn ${activeTab === "tasks" ? "active" : ""}`}
                    onClick={() => setActiveTab("tasks")}
                >
                    Tasks
                </button>
                <button
                    type="button"
                    className={`workspace-tab-btn ${activeTab === "members" ? "active" : ""}`}
                    onClick={() => setActiveTab("members")}
                >
                    Members ({members.length})
                </button>
            </div>

            {successMessage && <p className="task-success">{successMessage}</p>}

            {isAddMemberOpen && isAdmin && (
                <AddMemberModal
                    onClose={() => setIsAddMemberOpen(false)}
                    onAddMember={handleAddMember}
                />
            )}

            {activeTab === "tasks" ? (
                <Card
                    mode="workspace"
                    workspaceId={workspaceId}
                    workspaces={workspaces}
                    canManageTasks={isAdmin}
                    hideHeader
                    onTasksChanged={onWorkspacesChanged}
                    onUnauthorized={onUnauthorized}
                />
            ) : (
                <div className="workspace-members-section">
                    <div className="workspace-members-header">
                        <h2 className="section-subtitle">Workspace Members</h2>
                    </div>

                    {members.length === 0 ? (
                        <p className="task-message">No members found.</p>
                    ) : (
                        <div className="tasks-grid">
                            {members.map((member) => {
                                const role = (member.role || "member").toLowerCase();
                                return (
                                    <article
                                        key={member.userId}
                                        className="task-card"
                                    >
                                        <div className="task-card-header">
                                            <h2>
                                                {member.name || member.email}
                                            </h2>
                                            <span
                                                className={`workspace-role-badge ${role}`}
                                            >
                                                {role === "admin"
                                                    ? "Admin"
                                                    : "Member"}
                                            </span>
                                        </div>
                                        <p className="task-meta">
                                            Email: {member.email}
                                        </p>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};

export default WorkspaceDashboard;
