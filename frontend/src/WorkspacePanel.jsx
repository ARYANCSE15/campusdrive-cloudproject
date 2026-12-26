import { useCallback, useEffect, useState } from "react";
import {
  IconActivity,
  IconAlert,
  IconCheck,
  IconClock,
  IconCopy,
  IconHardDrive,
  IconKey,
  IconLink,
  IconRefresh,
  IconTrash,
} from "./Icons";

const mb = (bytes) => ((Number(bytes) || 0) / 1024 / 1024).toFixed(2);

// Dashboard: storage meter, invite code, active share links and activity log
export default function WorkspacePanel({ api, token, orgId, role, inviteCode, refreshKey }) {
  const [usage, setUsage] = useState(null);
  const [shares, setShares] = useState([]);
  const [activity, setActivity] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const canSeeDetails = role !== "viewer";

  const call = useCallback(
    async (path, options = {}) => {
      const res = await fetch(`${api}${path}`, {
        ...options,
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    },
    [api, token]
  );

  const fetchData = useCallback(async () => {
    const errors = [];
    let usageData = null;
    let sharesData = [];
    let activityData = [];

    const tasks = [
      call(`/api/tenants/${orgId}/usage`)
        .then((data) => {
          usageData = data;
        })
        .catch((e) => errors.push(e.message)),
    ];

    if (canSeeDetails) {
      tasks.push(
        call(`/api/organizations/${orgId}/shares`)
          .then((data) => {
            sharesData = Array.isArray(data) ? data : [];
          })
          .catch((e) => errors.push(e.message)),
        call(`/api/organizations/${orgId}/activity`)
          .then((data) => {
            activityData = Array.isArray(data) ? data : [];
          })
          .catch((e) => errors.push(e.message))
      );
    }

    await Promise.all(tasks);
    return { usageData, sharesData, activityData, errorMessage: errors.join(" · ") };
  }, [call, orgId, canSeeDetails]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { usageData, sharesData, activityData, errorMessage } = await fetchData();
      if (usageData) setUsage(usageData);
      if (canSeeDetails) {
        setShares(sharesData);
        setActivity(activityData);
      }
      setError(errorMessage);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [fetchData, canSeeDetails]);

  // Reload whenever files or share links change
  useEffect(() => {
    let cancelled = false;
    fetchData()
      .then(({ usageData, sharesData, activityData, errorMessage }) => {
        if (cancelled) return;
        if (usageData) setUsage(usageData);
        if (canSeeDetails) {
          setShares(sharesData);
          setActivity(activityData);
        }
        setError(errorMessage);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchData, canSeeDetails, refreshKey]);

  async function revoke(id) {
    try {
      await call(`/api/organizations/${orgId}/shares/${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  function copyInviteCode() {
    if (!inviteCode) return;
    navigator.clipboard.writeText(inviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  const percentUsed =
    usage && usage.quota > 0 ? Math.min(100, Math.round((usage.used / usage.quota) * 100)) : 0;
  const meterClass =
    percentUsed >= 90 ? "is-critical" : percentUsed >= 75 ? "is-warning" : "";

  return (
    <div>
      {error && (
        <div className="alert alert-error">
          <div className="alert-content">
            <IconAlert width={15} height={15} />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Top Metrics */}
      <div className="stats-grid">
        <div className={`stat-card ${inviteCode || canSeeDetails ? "stat-card-wide" : ""}`}>
          <div className="stat-card-top">
            <span className="stat-label">
              <IconHardDrive width={14} height={14} />
              Storage usage
            </span>
            {usage && <span className="badge badge-mono">{percentUsed}% used</span>}
          </div>

          {usage ? (
            <>
              <div className="stat-value">
                {mb(usage.used)} <span style={{ fontSize: 15, fontWeight: 500, color: "var(--text-muted)" }}>MB</span>
              </div>
              <div className="meter-track" role="progressbar" aria-valuenow={percentUsed} aria-valuemin={0} aria-valuemax={100}>
                <div className={`meter-fill ${meterClass}`} style={{ width: `${percentUsed}%` }} />
              </div>
              <div className="meter-caption">
                <span>{mb(usage.remaining)} MB remaining</span>
                <span>{mb(usage.quota)} MB quota</span>
              </div>
            </>
          ) : (
            <p className="stat-sub">Loading storage metrics...</p>
          )}
        </div>

        <div className="stat-card">
          <div className="stat-card-top">
            <span className="stat-label">
              <IconKey width={14} height={14} />
              Workspace access
            </span>
          </div>

          {inviteCode ? (
            <>
              <div className="invite-code-display">
                <code>{inviteCode}</code>
                <button
                  type="button"
                  className="btn-secondary btn-sm btn-icon"
                  onClick={copyInviteCode}
                  title="Copy invite code"
                  aria-label="Copy invite code"
                >
                  {copiedCode ? <IconCheck width={14} height={14} /> : <IconCopy width={14} height={14} />}
                </button>
              </div>
              <p className="stat-sub">Share this code so members can join.</p>
            </>
          ) : (
            <>
              <div className="stat-value stat-value-sm">{canSeeDetails ? shares.length : "—"}</div>
              <p className="stat-sub">
                {canSeeDetails ? "Active temporary share links" : "Viewer access enabled"}
              </p>
            </>
          )}
        </div>
      </div>

      {canSeeDetails && (
        <>
          {/* Active Share Links */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>
                  <IconLink width={15} height={15} />
                  Active share links
                  <span className="tab-count">{shares.length}</span>
                </h3>
                <p>Temporary public links expire automatically after 10 minutes.</p>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={load} disabled={loading}>
                <IconRefresh width={13} height={13} />
                {loading ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            {shares.length === 0 ? (
              <p className="empty-inline">No active share links right now.</p>
            ) : (
              <div className="data-list">
                {shares.map((share) => (
                  <div className="data-row" key={share.id}>
                    <div className="file-info">
                      <div className="file-icon-tile">
                        <IconLink width={15} height={15} />
                      </div>
                      <div className="file-meta">
                        <strong>{share.files?.name || "Shared file"}</strong>
                        <div className="file-meta-sub">
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <IconClock width={12} height={12} />
                            Expires {new Date(share.expires_at).toLocaleTimeString()}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="file-actions">
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={() => revoke(share.id)}
                      >
                        <IconTrash width={13} height={13} />
                        Revoke
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Activity */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <h3>
                  <IconActivity width={15} height={15} />
                  Recent activity
                  <span className="tab-count">{activity.length}</span>
                </h3>
                <p>Latest uploads, downloads, shares, and deletions in this workspace.</p>
              </div>
            </div>

            {activity.length === 0 ? (
              <p className="empty-inline">No activity recorded yet.</p>
            ) : (
              <div className="data-list">
                {activity.map((item) => (
                  <div className="activity-row" key={item.id}>
                    <div className="activity-main">
                      <span className="activity-dot" />
                      <div className="activity-text">
                        <strong>{item.user_email}</strong>
                        <span className="activity-action">{item.action}</span>
                        {item.file_name}
                      </div>
                    </div>
                    <time className="activity-time">
                      {new Date(item.created_at).toLocaleString()}
                    </time>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
