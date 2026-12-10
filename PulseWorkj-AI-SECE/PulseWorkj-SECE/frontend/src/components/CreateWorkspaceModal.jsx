import { useState } from "react";
import "./AddTaskPopup.css";

const CreateWorkspaceModal = ({ onClose, onCreate }) => {
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        const trimmedName = name.trim();
        if (!trimmedName) {
            setError("Workspace name is required.");
            return;
        }

        setError("");
        setSaving(true);

        try {
            await onCreate(trimmedName);
            onClose();
        } catch (err) {
            console.error(err);
            setError(
                err.response?.data?.message ||
                    (err.request && !err.response
                        ? "Network error. Please try again."
                        : "Failed to create workspace.")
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
                <h2 className="popup-title">Create Workspace</h2>

                <form className="popup-form" onSubmit={handleSubmit}>
                    <div className="popup-field">
                        <label htmlFor="workspace-name">Workspace Name</label>
                        <input
                            id="workspace-name"
                            type="text"
                            className={error ? "input-error" : ""}
                            placeholder="e.g., Development Team"
                            value={name}
                            onChange={(e) => {
                                setName(e.target.value);
                                if (error) setError("");
                            }}
                            disabled={saving}
                            autoFocus
                        />
                        {error && <p className="field-error">{error}</p>}
                    </div>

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
                            {saving ? "Creating..." : "Create Workspace"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default CreateWorkspaceModal;
