import { useCallback, useEffect, useState } from "react";
import { taskApi } from "../api";
import { isImageAttachment, normalizeStatus } from "../utils/taskHelpers";
import AddTaskPopup from "./AddTaskPopup";
import AiAnalyseModal from "./AiAnalyseModal";
import "./Card.css";

const FILTERS = ["All", "To do", "Doing", "Done"];

const Card = ({
    mode = "personal",
    workspaceId = "",
    workspaces = [],
    canManageTasks = true,
    hideHeader = false,
    onTasksChanged,
    onUnauthorized,
}) => {
    const [data, setData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [isPopupOpen, setIsPopupOpen] = useState(false);
    const [editingTask, setEditingTask] = useState(null);
    const [analysingTask, setAnalysingTask] = useState(null);
    const [filterStatus, setFilterStatus] = useState("All");

    const handleRequestError = useCallback(
        (err, fallbackMessage) => {
            console.error(err);
            if (err.response?.status === 401 && onUnauthorized) {
                onUnauthorized();
                return;
            }
            setError(err.response?.data?.message || fallbackMessage);
        },
        [onUnauthorized]
    );

    const fetchTasks = useCallback(
        (isCancelled = () => false) => {
            taskApi
                .getTasks()
                .then((tasks) => {
                    if (!isCancelled()) {
                        setData(tasks);
                        setError("");
                    }
                })
                .catch((err) => {
                    if (!isCancelled()) {
                        handleRequestError(
                            err,
                            "Failed to load tasks from the backend."
                        );
                    }
                })
                .finally(() => {
                    if (!isCancelled()) {
                        setLoading(false);
                    }
                });
        },
        [handleRequestError]
    );

    useEffect(() => {
        let cancelled = false;
        fetchTasks(() => cancelled);
        return () => {
            cancelled = true;
        };
    }, [fetchTasks]);

    const taskBelongsToCurrentView = useCallback(
        (task) => {
            if (!task) return false;
            if (mode === "workspace") {
                return (
                    task.visibility === "collaborate" &&
                    String(task.workspaceId) === String(workspaceId)
                );
            }
            return (task.visibility || "personal") === "personal";
        },
        [mode, workspaceId]
    );

    const handleAddTask = async (taskPayload) => {
        try {
            const createdTask = await taskApi.createTask(taskPayload);
            if (taskBelongsToCurrentView(createdTask)) {
                setData((prev) => [...prev, createdTask]);
            }
            setError("");
            onTasksChanged?.();
        } catch (err) {
            if (err.response?.status === 401 && onUnauthorized) {
                onUnauthorized();
            }
            throw err;
        }
    };

    const handleUpdateTask = async (id, taskPayload) => {
        try {
            const updatedTask = await taskApi.updateTask(id, taskPayload);
            setData((prev) => {
                if (!taskBelongsToCurrentView(updatedTask)) {
                    return prev.filter((task) => (task._id || task.id) !== id);
                }
                return prev.map((task) =>
                    (task._id || task.id) === id ? updatedTask : task
                );
            });
            setError("");
            onTasksChanged?.();
        } catch (err) {
            if (err.response?.status === 401 && onUnauthorized) {
                onUnauthorized();
            }
            throw err;
        }
    };

    const handleStatusChange = (id, newStatus) => {
        if (!canManageTasks) return;

        taskApi
            .updateTask(id, { status: newStatus })
            .then((updatedTask) => {
                setData((prev) =>
                    prev.map((task) =>
                        (task._id || task.id) === id ? updatedTask : task
                    )
                );
                setError("");
            })
            .catch((err) => {
                handleRequestError(err, "Failed to update task status.");
            });
    };

    const handleDeleteTask = (id) => {
        if (!canManageTasks) return;

        taskApi
            .deleteTask(id)
            .then(() => {
                setData((prev) =>
                    prev.filter((task) => (task._id || task.id) !== id)
                );
                setError("");
                onTasksChanged?.();
            })
            .catch((err) => {
                handleRequestError(err, "Failed to delete task.");
            });
    };

    const handleAnalyseTask = async (id, prompt) => {
        try {
            return await taskApi.analyseTask(id, prompt);
        } catch (err) {
            if (err.response?.status === 401 && onUnauthorized) {
                onUnauthorized();
            }
            throw err;
        }
    };

    const getStatusClass = (status) => {
        if (status === "Doing") return "status-doing";
        if (status === "Done") return "status-done";
        return "status-todo";
    };

    const scopedTasks = data.filter(taskBelongsToCurrentView);
    const filteredTasks = scopedTasks.filter((task) => {
        const currentStatus = normalizeStatus(task.status);
        return filterStatus === "All" || currentStatus === filterStatus;
    });

    const emptyMessage =
        mode === "workspace"
            ? "No tasks in this workspace."
            : "No personal tasks yet. Create your first task.";

    const headingTitle = mode === "workspace" ? "Workspace Tasks" : "Personal Tasks";

    return (
        <section className={hideHeader ? "workspace-tasks-section" : "tasks-container"}>
            <div className="tasks-header">
                {hideHeader ? <h2 className="section-subtitle">{headingTitle}</h2> : <h1>{headingTitle}</h1>}
                {canManageTasks && (
                    <button
                        type="button"
                        className="add-task-btn"
                        onClick={() => {
                            setEditingTask(null);
                            setIsPopupOpen(true);
                        }}
                    >
                        + New Task
                    </button>
                )}
            </div>

            <div className="filter-pills">
                {FILTERS.map((status) => (
                    <button
                        key={status}
                        type="button"
                        className={`filter-pill ${filterStatus === status ? "active" : ""}`}
                        onClick={() => setFilterStatus(status)}
                    >
                        {status}
                    </button>
                ))}
            </div>

            {(isPopupOpen || editingTask) && (
                <AddTaskPopup
                    key={editingTask ? editingTask._id || editingTask.id : "new-task"}
                    task={editingTask}
                    workspaces={workspaces}
                    defaultVisibility={mode === "workspace" ? "collaborate" : "personal"}
                    defaultWorkspaceId={mode === "workspace" ? workspaceId : ""}
                    onClose={() => {
                        setIsPopupOpen(false);
                        setEditingTask(null);
                    }}
                    onSave={(payload) =>
                        editingTask
                            ? handleUpdateTask(
                                editingTask._id || editingTask.id,
                                payload
                            )
                            : handleAddTask(payload)
                    }
                />
            )}

            {analysingTask && (
                <AiAnalyseModal
                    key={analysingTask._id || analysingTask.id}
                    task={analysingTask}
                    onClose={() => setAnalysingTask(null)}
                    onAnalyse={(prompt) =>
                        handleAnalyseTask(
                            analysingTask._id || analysingTask.id,
                            prompt
                        )
                    }
                />
            )}

            {loading && <p className="task-message">Loading tasks...</p>}
            {error && <p className="task-error">{error}</p>}
            {!loading && !error && filteredTasks.length === 0 && (
                <p className="task-message">{emptyMessage}</p>
            )}

            <div className="tasks-grid">
                {filteredTasks.map((task) => {
                    const taskId = task._id || task.id;
                    const status = normalizeStatus(task.status);
                    const attachments = Array.isArray(task.attachments)
                        ? task.attachments
                        : [];

                    return (
                        <article key={taskId} className="task-card">
                            <div className="task-card-header">
                                <h2>{task.title}</h2>
                                {canManageTasks && (
                                    <div className="task-card-actions">
                                        <button
                                            type="button"
                                            className="edit-task-btn"
                                            onClick={() => {
                                                setIsPopupOpen(false);
                                                setEditingTask(task);
                                            }}
                                            title="Edit task"
                                            aria-label="Edit task"
                                        >
                                            <svg
                                                width="15"
                                                height="15"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                aria-hidden="true"
                                            >
                                                <path d="M12 20h9" />
                                                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                                            </svg>
                                        </button>
                                        <button
                                            type="button"
                                            className="delete-task-btn"
                                            onClick={() => handleDeleteTask(taskId)}
                                            title="Delete task"
                                            aria-label="Delete task"
                                        >
                                            ×
                                        </button>
                                    </div>
                                )}
                            </div>

                            {task.description && (
                                <p className="task-desc">{task.description}</p>
                            )}

                            <div className="task-badges">
                                {canManageTasks ? (
                                    <select
                                        className={`task-status-select ${getStatusClass(status)}`}
                                        value={status}
                                        onChange={(e) =>
                                            handleStatusChange(taskId, e.target.value)
                                        }
                                    >
                                        <option value="To do">To do</option>
                                        <option value="Doing">Doing</option>
                                        <option value="Done">Done</option>
                                    </select>
                                ) : (
                                    <span
                                        className={`task-status-badge ${getStatusClass(status)}`}
                                    >
                                        {status}
                                    </span>
                                )}
                            </div>

                            {attachments.length > 0 && (
                                <div className="task-attachments-list">
                                    {attachments.map((att, index) => {
                                        const isImg =
                                            att.resourceType === "image" ||
                                            isImageAttachment(
                                                att.secureUrl,
                                                att.originalName
                                            );
                                        return isImg ? (
                                            <a
                                                key={att._id || att.publicId || index}
                                                href={att.secureUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="task-image-link"
                                            >
                                                <img
                                                    src={att.secureUrl}
                                                    alt={
                                                        att.originalName ||
                                                        task.title
                                                    }
                                                    className="task-attachment-img"
                                                />
                                            </a>
                                        ) : (
                                            <a
                                                key={att._id || att.publicId || index}
                                                href={att.secureUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="task-attachment-link"
                                            >
                                                {att.originalName ||
                                                    "View attachment"}
                                            </a>
                                        );
                                    })}
                                </div>
                            )}

                            {attachments.length === 0 &&
                                task.attachmentUrl &&
                                (isImageAttachment(
                                    task.attachmentUrl,
                                    task.attachmentName
                                ) ? (
                                    <a
                                        href={task.attachmentUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="task-image-link"
                                    >
                                        <img
                                            src={task.attachmentUrl}
                                            alt={
                                                task.attachmentName ||
                                                task.title
                                            }
                                            className="task-attachment-img"
                                        />
                                    </a>
                                ) : (
                                    <a
                                        href={task.attachmentUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="task-attachment-link"
                                    >
                                        {task.attachmentName ||
                                            "View attachment"}
                                    </a>
                                ))}

                            <div className="task-footer">
                                {task.owner ? (
                                    <p className="task-meta">
                                        Owner: {task.owner}
                                    </p>
                                ) : (
                                    <span />
                                )}
                                <button
                                    type="button"
                                    className="ai-analyse-btn"
                                    onClick={() => setAnalysingTask(task)}
                                >
                                    🤖 AI Analyse
                                </button>
                            </div>
                        </article>
                    );
                })}
            </div>
        </section>
    );
};

export default Card;
