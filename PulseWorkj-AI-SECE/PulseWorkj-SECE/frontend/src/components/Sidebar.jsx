import "./Sidebar.css";

const Sidebar = ({
    activeSection,
    activeWorkspaceId = "",
    workspaces = [],
    onSelectPath,
    onLogout,
}) => {
    const isTasksActive =
        activeSection === "personal" ||
        activeSection === "collaborate" ||
        activeSection === "workspace";

    return (
        <aside className="sidebar">
            <nav className="sidebar-nav">
                <div className="sidebar-group">
                    <button
                        type="button"
                        className={`sidebar-btn ${isTasksActive ? "active" : ""}`}
                        onClick={() => onSelectPath("/tasks/personal")}
                    >
                        Tasks
                    </button>

                    <div className="sidebar-subnav">
                        <button
                            type="button"
                            className={`sidebar-subbtn ${activeSection === "personal" ? "active" : ""}`}
                            onClick={() => onSelectPath("/tasks/personal")}
                        >
                            Personal
                        </button>

                        <button
                            type="button"
                            className={`sidebar-subbtn ${activeSection === "collaborate" ? "active" : ""}`}
                            onClick={() => onSelectPath("/tasks/collaborate")}
                        >
                            Collaborate
                        </button>

                        {workspaces.length > 0 && (
                            <div className="sidebar-workspaces">
                                {workspaces.map((ws) => {
                                    const wsId = String(
                                        ws._id || ws.workspaceId
                                    );
                                    const isSelected =
                                        activeSection === "workspace" &&
                                        String(activeWorkspaceId) === wsId;

                                    return (
                                        <button
                                            key={wsId}
                                            type="button"
                                            className={`sidebar-ws-btn ${isSelected ? "active" : ""}`}
                                            onClick={() =>
                                                onSelectPath(
                                                    `/tasks/collaborate/${wsId}`
                                                )
                                            }
                                            title={ws.name}
                                        >
                                            {ws.name}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                <button
                    type="button"
                    className={`sidebar-btn ${activeSection === "users" ? "active" : ""}`}
                    onClick={() => onSelectPath("/users")}
                >
                    Users
                </button>
            </nav>

            <button
                type="button"
                className="sidebar-logout-btn"
                onClick={onLogout}
            >
                Logout
            </button>
        </aside>
    );
};

export default Sidebar;
