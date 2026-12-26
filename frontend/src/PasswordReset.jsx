import { useState } from "react";
import { IconAlert, IconArrowLeft, IconKey, IconLock } from "./Icons";

// Without a token: ask for the email. With a token: set a new password.
export default function PasswordReset({ api, token, onBack }) {
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setIsError(false);

    try {
      const res = await fetch(`${api}/api/auth/${token ? "reset" : "forgot"}-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token ? { token, password: value } : { email: value }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIsError(true);
        setMessage(data.error || "Something went wrong");
      } else {
        setMessage(data.message || "Request sent successfully");
      }
    } catch {
      setIsError(true);
      setMessage("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-card">
        <div className="auth-card-header">
          <div className="brand">
            <div className="brand-logo">CD</div>
            <span className="brand-name">CampusDrive</span>
          </div>

          <div className="auth-reset-icon">
            {token ? <IconLock width={18} height={18} /> : <IconKey width={18} height={18} />}
          </div>

          <h2>{token ? "Set a new password" : "Reset your password"}</h2>
          <p>
            {token
              ? "Choose a new password with at least 6 characters."
              : "Enter your account email and we'll send you a reset link."}
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="reset-input">{token ? "New password" : "Email address"}</label>
            <input
              id="reset-input"
              type={token ? "password" : "email"}
              placeholder={token ? "Minimum 6 characters" : "you@example.com"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              minLength={token ? 6 : undefined}
              required
            />
          </div>

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "Please wait..." : token ? "Update password" : "Send reset link"}
          </button>
        </form>

        {message && (
          <div className={`alert ${isError ? "alert-error" : "alert-success"}`}>
            <div className="alert-content">
              <IconAlert width={15} height={15} />
              <span>{message}</span>
            </div>
          </div>
        )}

        <div className="auth-back-wrap">
          <button type="button" className="link-button" onClick={onBack}>
            <IconArrowLeft width={14} height={14} />
            Back to sign in
          </button>
        </div>
      </div>
    </div>
  );
}
