import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { authApi } from "../api";
import "./Login.css";

const Login = ({ onLogin }) => {
    const location = useLocation();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();

        const trimmedEmail = email.trim();
        if (!trimmedEmail || !trimmedEmail.includes("@")) {
            setError("Please enter a valid email.");
            return;
        }

        if (!password) {
            setError("Please enter your password.");
            return;
        }

        setError("");
        setLoading(true);

        try {
            const data = await authApi.login({
                email: trimmedEmail,
                password,
            });
            if (!data?.token) {
                setError("Login failed: missing authentication token.");
                return;
            }
            onLogin(data);
        } catch (err) {
            const message =
                err.response?.data?.message ||
                (err.request && !err.response
                    ? "Unable to reach the server. Please make sure the backend is running."
                    : "Unable to log in. Please check your credentials and try again.");
            setError(message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="login-page">
            <div className="login-card">
                <p className="login-brand">Pulse Works</p>
                <h1>Login</h1>

                {location.state?.signupSuccess && (
                    <p className="login-success" role="status">
                        {location.state.signupSuccess}
                    </p>
                )}

                <form className="login-form" onSubmit={handleSubmit}>
                    <div className="login-field">
                        <label htmlFor="login-email">Email</label>
                        <input
                            id="login-email"
                            type="email"
                            placeholder="Enter your email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            disabled={loading}
                            autoFocus
                        />
                    </div>

                    <div className="login-field">
                        <label htmlFor="login-password">Password</label>
                        <input
                            id="login-password"
                            type="password"
                            placeholder="Enter your password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            disabled={loading}
                        />
                    </div>

                    {error && <p className="login-error">{error}</p>}

                    <button
                        type="submit"
                        className="login-submit-btn"
                        disabled={loading}
                    >
                        {loading ? "Logging in..." : "Log in"}
                    </button>
                </form>
                <p className="login-footer-link">
                    Don't have an account? <Link to="/signup">Sign up</Link>
                </p>
            </div>
        </div>
    );
};

export default Login;
