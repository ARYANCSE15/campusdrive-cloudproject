
import { useState } from "react";
import "./App.css";

function App() {
  const [isLogin, setIsLogin] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");
    setLoading(true);

    try {
      const endpoint = isLogin
        ? "/api/auth/login"
        : "/api/auth/register";

      const response = await fetch(
        `${import.meta.env.VITE_API_URL}${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isLogin
              ? { email, password }
              : { fullName, email, password }
          ),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || "Something went wrong");
      }

      if (isLogin) {
        const accessToken =
          result.session?.access_token ||
          result.data?.session?.access_token ||
          result.access_token;

        if (!accessToken) {
          throw new Error(
            "Login succeeded, but no access token was returned."
          );
        }

        localStorage.setItem("campusdrive_token", accessToken);
        setUserEmail(email);
        setIsAuthenticated(true);
        setPassword("");
      } else {
        setMessage("Registration successful! You can now log in.");
        setIsLogin(true);
        setPassword("");
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("campusdrive_token");
    setIsAuthenticated(false);
    setUserEmail("");
    setEmail("");
    setPassword("");
    setMessage("");
  };

  // Dashboard after successful login
  if (isAuthenticated) {
    return (
      <div className="auth-page">
        <nav className="navbar">
          <div className="brand">
            <span className="brand-icon">
              <svg viewBox="0 0 40 40" fill="none">
                <path
                  d="M5 12.5C5 10.57 6.57 9 8.5 9H16L20 13H31.5C33.43 13 35 14.57 35 16.5V28.5C35 30.43 33.43 32 31.5 32H8.5C6.57 32 5 30.43 5 28.5V12.5Z"
                  fill="white"
                />
                <path
                  d="M14 20.5L19 25.5L27 17.5"
                  stroke="#173B70"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span>CampusDrive</span>
          </div>

          <button onClick={handleLogout} className="submit-btn">
            Logout
          </button>
        </nav>

        <main className="dashboard-container">
          <section className="welcome-section">
            <h1>
              Welcome to
              <br />
              <span>CampusDrive.</span>
            </h1>
            <p>
              Your account is active. Your campus workspace
              starts here.
            </p>
          </section>

          <section className="auth-card">
            <div className="form-heading">
              <h2>Your Dashboard</h2>
              <p>You are successfully signed in.</p>
            </div>

            <div className="message">
              Logged in as: {userEmail}
            </div>

            <div className="feature-list">
              <div>
                <span className="check-icon">✓</span>
                Account authenticated
              </div>
              <div>
                <span className="check-icon">✓</span>
                Secure session created
              </div>
              <div>
                <span className="check-icon">✓</span>
                Ready to create a workspace
              </div>
            </div>
          </section>
        </main>

        <footer>
          © 2026 CampusDrive. Built for collaborative campus teams.
        </footer>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <nav className="navbar">
        <div className="brand">
          <span className="brand-icon">
            <svg
              viewBox="0 0 40 40"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M5 12.5C5 10.57 6.57 9 8.5 9H16L20 13H31.5C33.43 13 35 14.57 35 16.5V28.5C35 30.43 33.43 32 31.5 32H8.5C6.57 32 5 30.43 5 28.5V12.5Z"
                fill="white"
              />
              <path
                d="M14 20.5L19 25.5L27 17.5"
                stroke="#173B70"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span>CampusDrive</span>
        </div>
      </nav>

      <main className="auth-container">
        <section className="welcome-section">
          <h1>
            Everything your
            <br />
            team needs,
            <br />
            <span>in one place.</span>
          </h1>

          <p>
            A secure shared workspace for college clubs and
            departments. Store, organize and share files with
            your team.
          </p>

          <div className="feature-list">
            <div>
              <span className="check-icon">✓</span>
              Organized team workspaces
            </div>
            <div>
              <span className="check-icon">✓</span>
              Secure file storage
            </div>
            <div>
              <span className="check-icon">✓</span>
              Controlled sharing and access
            </div>
          </div>
        </section>

        <section className="auth-card">
          <div className="form-heading">
            <h2>
              {isLogin ? "Welcome back" : "Create your account"}
            </h2>
            <p>
              {isLogin
                ? "Sign in to access your workspace."
                : "Get started with your CampusDrive account."}
            </p>
          </div>

          <div className="auth-tabs">
            <button
              type="button"
              className={isLogin ? "active" : ""}
              onClick={() => {
                setIsLogin(true);
                setMessage("");
              }}
            >
              Sign in
            </button>

            <button
              type="button"
              className={!isLogin ? "active" : ""}
              onClick={() => {
                setIsLogin(false);
                setMessage("");
              }}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {!isLogin && (
              <label>
                Full name
                <input
                  type="text"
                  placeholder="Your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </label>
            )}

            <label>
              Email address
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>

            <label>
              Password
              <input
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </label>

            {message && (
              <div className="message" role="status">
                {message}
              </div>
            )}

            <button
              type="submit"
              className="submit-btn"
              disabled={loading}
            >
              {loading
                ? "Please wait..."
                : isLogin
                  ? "Sign in to CampusDrive →"
                  : "Create account →"}
            </button>
          </form>

          <p className="security-note">
            Your workspace. Your files. Your control.
          </p>
        </section>
      </main>

      <footer>
        © 2026 CampusDrive. Built for collaborative campus teams.
      </footer>
    </div>
  );
}

export default App;
