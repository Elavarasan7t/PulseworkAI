import { useState } from "react";
import "./AddTaskPopup.css";
import "./AiAnalyseModal.css";

const getFriendlyErrorMessage = (err) => {
    const status = err.response?.status;
    if (status === 400) {
        return (
            err.response?.data?.message ||
            "Unable to analyse this task. Please check the task description and request."
        );
    }
    if (status === 401) {
        return "Authentication required. Please log in again.";
    }
    if (status === 404) {
        return "Task not found.";
    }
    if (status === 429) {
        return "Too many AI requests. Please wait a few minutes and try again.";
    }
    return "Failed to analyse task right now. Please try again later.";
};

const AiAnalyseModal = ({ task, onClose, onAnalyse }) => {
    const [customPrompt, setCustomPrompt] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [aiResponse, setAiResponse] = useState("");

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;

        setError("");
        setLoading(true);

        try {
            const data = await onAnalyse(customPrompt);
            setAiResponse(data?.response || "No response received from AI.");
        } catch (err) {
            setError(getFriendlyErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div
            className="popup-overlay"
            onClick={(e) => {
                if (e.target === e.currentTarget && !loading && !aiResponse) {
                    onClose();
                }
            }}
        >
            <div className="popup-modal ai-analyse-modal">
                <h2 className="popup-title">🤖 AI Task Analysis</h2>

                <div className="popup-form">
                    <div className="ai-task-summary">
                        <span className="ai-section-label">Task:</span>
                        <p className="ai-task-title">{task.title}</p>
                    </div>

                    <form className="popup-form" onSubmit={handleSubmit}>
                        <div className="popup-field">
                            <label htmlFor="ai-custom-prompt">
                                Optional prompt:
                            </label>
                            <textarea
                                id="ai-custom-prompt"
                                rows={3}
                                placeholder='e.g., "Summarize this task in 3 bullet points."'
                                value={customPrompt}
                                onChange={(e) => setCustomPrompt(e.target.value)}
                                disabled={loading}
                            />
                        </div>

                        {error && <p className="ai-error-box">{error}</p>}

                        {aiResponse && (
                            <div className="ai-response-section">
                                <span className="ai-section-label">
                                    AI Response:
                                </span>
                                <div className="ai-response-box">
                                    {aiResponse}
                                </div>
                            </div>
                        )}

                        <div className="popup-actions">
                            <button
                                type="button"
                                className="popup-cancel-btn"
                                onClick={onClose}
                                disabled={loading}
                            >
                                {aiResponse ? "Close" : "Cancel"}
                            </button>
                            <button
                                type="submit"
                                className="popup-save-btn"
                                disabled={loading}
                            >
                                {loading ? "Analysing..." : "Analyse"}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default AiAnalyseModal;
