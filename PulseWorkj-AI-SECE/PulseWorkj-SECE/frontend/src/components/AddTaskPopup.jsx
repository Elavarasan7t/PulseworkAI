import { useEffect, useState } from "react";
import { workspaceApi } from "../api";
import { isImageAttachment, normalizeStatus } from "../utils/taskHelpers";
import "./AddTaskPopup.css";

const OWNERS = ["Hariharan", "Karthik", "Sanjaysrinivas"];
const MAX_ATTACHMENTS = 5;

const getCurrentUserName = () => {
    try {
        const raw = localStorage.getItem("user");
        if (!raw) return "";
        const parsed = JSON.parse(raw);
        return parsed?.name || "";
    } catch {
        return "";
    }
};

const AddTaskPopup = ({
    task = null,
    workspaces: providedWorkspaces = null,
    defaultVisibility = "personal",
    defaultWorkspaceId = "",
    onClose,
    onSave,
}) => {
    const isEditing = Boolean(task);
    const currentUserName = getCurrentUserName();

    const initialVisibility =
        task?.visibility === "collaborate" || task?.visibility === "personal"
            ? task.visibility
            : defaultVisibility;

    const initialWorkspaceId =
        initialVisibility === "collaborate"
            ? String(task?.workspaceId || defaultWorkspaceId || "")
            : "";

    const [title, setTitle] = useState(task?.title || "");
    const [description, setDescription] = useState(task?.description || "");
    const [owner, setOwner] = useState(
        task?.owner || currentUserName || OWNERS[0]
    );
    const [status, setStatus] = useState(normalizeStatus(task?.status));
    const [visibility, setVisibility] = useState(initialVisibility);
    const [workspaceId, setWorkspaceId] = useState(initialWorkspaceId);
    const [fetchedWorkspaces, setFetchedWorkspaces] = useState([]);
    const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);

    const workspaces = providedWorkspaces ?? fetchedWorkspaces;

    const [existingAttachments, setExistingAttachments] = useState(() =>
        Array.isArray(task?.attachments) ? task.attachments : []
    );
    const [removedAttachmentIds, setRemovedAttachmentIds] = useState([]);
    const [legacyAttachment, setLegacyAttachment] = useState({
        url: task?.attachmentUrl || "",
        name: task?.attachmentName || "",
    });
    const [selectedFiles, setSelectedFiles] = useState([]);
    const [filePreviews, setFilePreviews] = useState([]);
    const [titleError, setTitleError] = useState("");
    const [workspaceError, setWorkspaceError] = useState("");
    const [submitError, setSubmitError] = useState("");
    const [saving, setSaving] = useState(false);

    const baseOwners =
        currentUserName && !OWNERS.includes(currentUserName)
            ? [currentUserName, ...OWNERS]
            : OWNERS;

    const ownerOptions =
        task?.owner && !baseOwners.includes(task.owner)
            ? [task.owner, ...baseOwners]
            : baseOwners;

    useEffect(() => {
        if (visibility !== "collaborate" || providedWorkspaces !== null) {
            return;
        }

        let cancelled = false;

        workspaceApi
            .getWorkspaces()
            .then((list) => {
                if (!cancelled) {
                    setFetchedWorkspaces(list);
                }
            })
            .catch((err) => {
                console.error("Failed to load workspaces:", err);
            })
            .finally(() => {
                if (!cancelled) {
                    setLoadingWorkspaces(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [visibility, providedWorkspaces]);

    useEffect(() => {
        return () => {
            filePreviews.forEach((preview) => {
                if (preview.url) {
                    URL.revokeObjectURL(preview.url);
                }
            });
        };
    }, [filePreviews]);

    const handleVisibilityChange = (nextVisibility) => {
        setVisibility(nextVisibility);
        setWorkspaceError("");
        setSubmitError("");
        if (nextVisibility === "personal") {
            setWorkspaceId("");
        } else {
            if (!workspaceId && defaultWorkspaceId) {
                setWorkspaceId(String(defaultWorkspaceId));
            }
            if (providedWorkspaces === null && fetchedWorkspaces.length === 0) {
                setLoadingWorkspaces(true);
            }
        }
    };

    const handleFileChange = (e) => {
        const files = Array.from(e.target.files || []);
        filePreviews.forEach((preview) => {
            if (preview.url) {
                URL.revokeObjectURL(preview.url);
            }
        });

        if (existingAttachments.length + files.length > MAX_ATTACHMENTS) {
            setSubmitError(
                `You can attach at most ${MAX_ATTACHMENTS} files per task.`
            );
        } else {
            setSubmitError("");
        }

        setSelectedFiles(files);
        setFilePreviews(
            files.map((file) => ({
                name: file.name,
                url: file.type.startsWith("image/")
                    ? URL.createObjectURL(file)
                    : "",
            }))
        );
    };

    const handleRemoveExistingAttachment = (attachmentId) => {
        setExistingAttachments((prev) =>
            prev.filter((att) => String(att._id) !== String(attachmentId))
        );
        setRemovedAttachmentIds((prev) => [
            ...prev,
            String(attachmentId),
        ]);
    };

    const handleRemoveLegacyAttachment = () => {
        setLegacyAttachment({ url: "", name: "" });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        const trimmedTitle = title.trim();
        if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
            setTitleError("Title must be 3-120 characters");
            return;
        }

        if (visibility === "collaborate" && !workspaceId) {
            setWorkspaceError("Please select a workspace for collaborative tasks.");
            return;
        }

        if (existingAttachments.length + selectedFiles.length > MAX_ATTACHMENTS) {
            setSubmitError(
                `You can attach at most ${MAX_ATTACHMENTS} files per task.`
            );
            return;
        }

        setTitleError("");
        setWorkspaceError("");
        setSubmitError("");
        setSaving(true);

        try {
            const hasFileChanges =
                selectedFiles.length > 0 || removedAttachmentIds.length > 0;

            let payload;
            if (hasFileChanges) {
                const formData = new FormData();
                formData.append("title", trimmedTitle);
                formData.append("description", description.trim());
                formData.append("owner", owner);
                formData.append("status", status);
                formData.append("visibility", visibility);

                if (visibility === "collaborate") {
                    formData.append("workspaceId", workspaceId);
                }

                if (removedAttachmentIds.length > 0) {
                    formData.append(
                        "removeAttachmentIds",
                        JSON.stringify(removedAttachmentIds)
                    );
                }

                selectedFiles.forEach((file) => {
                    formData.append("attachments", file);
                });

                payload = formData;
            } else {
                payload = {
                    title: trimmedTitle,
                    description: description.trim(),
                    owner,
                    status,
                    visibility,
                };

                if (visibility === "collaborate") {
                    payload.workspaceId = workspaceId;
                }
            }

            await onSave(payload);
            onClose();
        } catch (err) {
            console.error(err);
            setSubmitError(
                err.response?.data?.message ||
                    "Failed to save task. Please try again."
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="popup-overlay"
            onClick={(e) => {
                if (e.target === e.currentTarget && !saving) onClose();
            }}
        >
            <div className="popup-modal">
                <h2 className="popup-title">
                    {isEditing ? "Edit Task" : "New Task"}
                </h2>

                <form className="popup-form" onSubmit={handleSubmit}>
                    <div className="popup-field">
                        <label htmlFor="task-title">Title</label>
                        <input
                            id="task-title"
                            type="text"
                            className={titleError ? "input-error" : ""}
                            placeholder="Enter task title"
                            value={title}
                            onChange={(e) => {
                                setTitle(e.target.value);
                                if (titleError) setTitleError("");
                            }}
                            disabled={saving}
                            autoFocus
                        />
                        {titleError && <p className="field-error">{titleError}</p>}
                    </div>

                    <div className="popup-field">
                        <label htmlFor="task-description">Description</label>
                        <textarea
                            id="task-description"
                            rows={3}
                            placeholder="Enter task description"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            disabled={saving}
                        />
                    </div>

                    <div className="popup-row">
                        <div className="popup-field">
                            <label htmlFor="task-visibility">Visibility</label>
                            <select
                                id="task-visibility"
                                value={visibility}
                                onChange={(e) =>
                                    handleVisibilityChange(e.target.value)
                                }
                                disabled={saving}
                            >
                                <option value="personal">Personal</option>
                                <option value="collaborate">Collaborate</option>
                            </select>
                        </div>

                        {visibility === "collaborate" && (
                            <div className="popup-field">
                                <label htmlFor="task-workspace">Workspace</label>
                                <select
                                    id="task-workspace"
                                    className={workspaceError ? "input-error" : ""}
                                    value={workspaceId}
                                    onChange={(e) => {
                                        setWorkspaceId(e.target.value);
                                        if (workspaceError) setWorkspaceError("");
                                    }}
                                    disabled={saving || loadingWorkspaces}
                                >
                                    <option value="">
                                        {loadingWorkspaces
                                            ? "Loading workspaces..."
                                            : "Select workspace"}
                                    </option>
                                    {workspaces.map((ws) => {
                                        const id = String(ws._id || ws.workspaceId);
                                        return (
                                            <option key={id} value={id}>
                                                {ws.name} ({ws.role})
                                            </option>
                                        );
                                    })}
                                </select>
                                {workspaceError && (
                                    <p className="field-error">{workspaceError}</p>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="popup-row">
                        <div className="popup-field">
                            <label htmlFor="task-owner">Assign user</label>
                            <select
                                id="task-owner"
                                value={owner}
                                onChange={(e) => setOwner(e.target.value)}
                                disabled={saving}
                            >
                                {ownerOptions.map((name) => (
                                    <option key={name} value={name}>
                                        {name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="popup-field">
                            <label htmlFor="task-status">Status</label>
                            <select
                                id="task-status"
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}
                                disabled={saving}
                            >
                                <option value="To do">To do</option>
                                <option value="Doing">Doing</option>
                                <option value="Done">Done</option>
                            </select>
                        </div>
                    </div>

                    <div className="popup-field">
                        <label htmlFor="task-file">
                            Attach files or photos (optional, max {MAX_ATTACHMENTS})
                        </label>
                        <input
                            id="task-file"
                            type="file"
                            multiple
                            onChange={handleFileChange}
                            disabled={saving}
                        />
                        {filePreviews.length > 0 && (
                            <div className="popup-preview-list">
                                {filePreviews.map((preview, idx) =>
                                    preview.url ? (
                                        <img
                                            key={`${preview.name}-${idx}`}
                                            src={preview.url}
                                            alt={preview.name || "Selected preview"}
                                            className="popup-image-preview"
                                        />
                                    ) : (
                                        <p
                                            key={`${preview.name}-${idx}`}
                                            className="popup-selected-file-name"
                                        >
                                            {preview.name}
                                        </p>
                                    )
                                )}
                            </div>
                        )}

                        {existingAttachments.length > 0 && (
                            <div className="popup-attachments-list">
                                {existingAttachments.map((att) => (
                                    <div
                                        key={att._id}
                                        className="popup-attachment-current"
                                    >
                                        {att.resourceType === "image" ||
                                        isImageAttachment(
                                            att.secureUrl,
                                            att.originalName
                                        ) ? (
                                            <img
                                                src={att.secureUrl}
                                                alt={
                                                    att.originalName ||
                                                    "Current attachment"
                                                }
                                                className="popup-image-preview"
                                            />
                                        ) : (
                                            <a
                                                href={att.secureUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="popup-attachment-link"
                                            >
                                                {att.originalName ||
                                                    "Current attachment"}
                                            </a>
                                        )}
                                        <button
                                            type="button"
                                            className="popup-remove-attachment-btn"
                                            onClick={() =>
                                                handleRemoveExistingAttachment(
                                                    att._id
                                                )
                                            }
                                            disabled={saving}
                                        >
                                            Remove attachment
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {existingAttachments.length === 0 &&
                            selectedFiles.length === 0 &&
                            legacyAttachment.url && (
                                <div className="popup-attachment-current">
                                    {isImageAttachment(
                                        legacyAttachment.url,
                                        legacyAttachment.name
                                    ) ? (
                                        <img
                                            src={legacyAttachment.url}
                                            alt={
                                                legacyAttachment.name ||
                                                "Current attachment"
                                            }
                                            className="popup-image-preview"
                                        />
                                    ) : (
                                        <a
                                            href={legacyAttachment.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="popup-attachment-link"
                                        >
                                            {legacyAttachment.name ||
                                                "Current attachment"}
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        className="popup-remove-attachment-btn"
                                        onClick={handleRemoveLegacyAttachment}
                                        disabled={saving}
                                    >
                                        Remove attachment
                                    </button>
                                </div>
                            )}
                    </div>

                    {submitError && <p className="field-error">{submitError}</p>}

                    <div className="popup-actions">
                        <button
                            type="button"
                            className="popup-cancel-btn"
                            onClick={onClose}
                            disabled={saving}
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="popup-save-btn"
                            disabled={saving}
                        >
                            {saving
                                ? "Saving..."
                                : isEditing
                                  ? "Save changes"
                                  : "Save task"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AddTaskPopup;
