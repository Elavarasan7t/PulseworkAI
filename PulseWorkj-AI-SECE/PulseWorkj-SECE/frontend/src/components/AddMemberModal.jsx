import { useState } from "react";
import "./AddTaskPopup.css";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AddMemberModal = ({ onClose, onAddMember }) => {
    const [email, setEmail] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        const trimmedEmail = email.trim();
        if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
            setError("Please enter a valid registered email address.");
            return;
        }

        setError("");
        setSaving(true);

        try {
            await onAddMember(trimmedEmail);
            onClose();
        } catch (err) {
            console.error(err);
            const status = err.response?.status;
            const serverMessage = err.response?.data?.message;

            if (serverMessage) {
                setError(serverMessage);
            } else if (status === 404) {
                setError("User not found with that email.");
            } else if (status === 409) {
                setError("User is already a member of this workspace.");
            } else if (status === 403) {
                setError("Only workspace admins can add members.");
            } else if (err.request && !err.response) {
                setError("Network error. Please check your connection and try again.");
            } else {
                setError("Failed to add member.");
            }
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
                <h2 className="popup-title">Add Workspace Member</h2>

                <form className="popup-form" onSubmit={handleSubmit}>
                    <div className="popup-field">
                        <label htmlFor="member-email">Registered User Email</label>
                        <input
                            id="member-email"
                            type="email"
                            className={error ? "input-error" : ""}
                            placeholder="friend@example.com"
                            value={email}
                            onChange={(e) => {
                                setEmail(e.target.value);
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
                            {saving ? "Adding..." : "Add Member"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AddMemberModal;
