import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../../../api"; // make sure path is correct
import { useAuth } from "../../../context/AuthContext";
import "./Login.css";

function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const navigate = useNavigate();
  const { login: signIn } = useAuth();

  const login = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!username || !password) {
      setError("Please enter both username and password.");
      return;
    }

    setIsLoading(true);

    try {
      const res = await api.post("/users/login", { username, password });

      // Successful login: keep the token and the user (role and permissions).
      signIn(res.data.token, res.data.data);
      setSuccess("Login Successful!");
      navigate("/owner/dashboard/overview");
    } catch (err) {
      console.error("Login error:", err);
      setError(err.response?.data?.error || err.response?.data?.message || "Login failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-box">
        <img className="login-logo" src="/total-logo.png" alt="" />
        <h1>Sign in</h1>
        <p className="login-subtitle">Birhane Teferi stock and sales system. Use the account your administrator gave you.</p>

        {error && <div className="error-message">{error}</div>}
        {success && <div className="success-message">{success}</div>}

        <form onSubmit={login}>
          <div className="input-group">
            <label htmlFor="username">Username</label>
            <input
              type="text"
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your username"
              required
            />
          </div>

          <div className="input-group">
            <label htmlFor="password">Password</label>
            <input
              type="password"
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>

          <button type="submit" className="btn-submit" disabled={isLoading}>
            {isLoading ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="login-foot">
          Visiting? <Link to="/demo">Try the live demo</Link> (no account needed)
          <span aria-hidden="true"> · </span>
          <Link to="/">Back to the website</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
