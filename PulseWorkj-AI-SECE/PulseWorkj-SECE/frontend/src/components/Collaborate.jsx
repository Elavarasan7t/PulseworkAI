import { useState } from "react";
import { useNavigate } from "react-router-dom";
import CreateWorkspaceModal from "./CreateWorkspaceModal";
import "./Card.css";

const Collaborate = ({
    workspaces = [],
    loading = false,
    error = "",
    onCreateWorkspace,
}) => {
    const navigate = useNavigate();
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [successMessage, setSuccessMessage] = useState("");

    const handleCreate = async (name) => {
        const created = await onCreateWorkspace(name);
        setSuccessMessage(
            `Workspace "${created?.name || name}" created successfully.`
        );
    };

    return (
        <section className="tasks-container">
            <div className="tasks-header">
                <h1>Collaborate</h1>
                <button
                    type="button"
                    className="add-task-btn"
                    onClick={() => {
                        setSuccessMessage("");
                        setIsCreateModalOpen(true);
                    }}
                >
                    + Create Workspace
                </button>
            </div>

            {isCreateModalOpen && (
                <CreateWorkspaceModal
                    onClose={() => setIsCreateModalOpen(false)}
                    onCreate={handleCreate}
                />
            )}

            {successMessage && <p className="task-success">{successMessage}</p>}
            {loading && <p className="task-message">Loading workspaces...</p>}
            {error && <p className="task-error">{error}</p>}
            {!loading && !error && workspaces.length === 0 && (
                <p className="task-message">
                    You are not part of any workspace yet.
                </p>
            )}

            <div className="tasks-grid">
                {workspaces.map((ws) => {
                    const wsId = String(ws._id || ws.workspaceId);
                    const role = (ws.role || "member").toLowerCase();

                    return (
                        <article key={wsId} className="task-card">
                            <div className="task-card-header">
                                <h2>{ws.name}</h2>
                                <span className={`workspace-role-badge ${role}`}>
                                    {role === "admin" ? "Admin" : "Member"}
                                </span>
                            </div>

                            <div className="workspace-card-stats">
                                <span>Tasks: {ws.taskCount ?? 0}</span>
                                <span>Members: {ws.memberCount ?? 0}</span>
                            </div>

                            <button
                                type="button"
                                className="workspace-open-btn"
                                onClick={() =>
                                    navigate(`/tasks/collaborate/${wsId}`)
                                }
                            >
                                Open Workspace
                            </button>
                        </article>
                    );
                })}
            </div>
        </section>
    );
};

export default Collaborate;
