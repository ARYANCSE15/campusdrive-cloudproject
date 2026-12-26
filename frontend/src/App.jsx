
import { useEffect, useState } from "react";
import "./App.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

function App() {
  const [isLogin, setIsLogin] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(
    Boolean(localStorage.getItem("campusdrive_token"))
  );

  const [token, setToken] = useState(
    localStorage.getItem("campusdrive_token") || ""
  );

  const [email, setEmail] = useState(
    localStorage.getItem("campusdrive_email") || ""
  );

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [organizations, setOrganizations] = useState([]);
  const [organizationName, setOrganizationName] = useState("");
  const [selectedOrg, setSelectedOrg] = useState(null);
  const [role, setRole] = useState("");

  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [folderName, setFolderName] = useState("");
  const [currentFolder, setCurrentFolder] = useState(null);
  const [folderStack, setFolderStack] = useState([]);

  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [activeFileId, setActiveFileId] = useState(null);

  // RBAC member management
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [updatingMember, setUpdatingMember] = useState(null);

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const canUpload = ["owner", "admin", "member"].includes(role);
  const canCreateFolders = ["owner", "admin", "member"].includes(role);
  const canManageMembers = ["owner", "admin"].includes(role);

  // ======================================
  // AUTHENTICATION
  // ======================================

  async function handleAuth(e) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const endpoint = isLogin
        ? "/api/auth/login"
        : "/api/auth/register";

      const body = isLogin
        ? { email, password }
        : { fullName, email, password };

      const response = await fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Authentication failed");
      }

      if (!data.token) {
        setMessage(
          "Registration successful. Verify your email, then sign in."
        );
        setIsLogin(true);
        return;
      }

      localStorage.setItem("campusdrive_token", data.token);
      localStorage.setItem("campusdrive_email", email);

      setToken(data.token);
      setIsAuthenticated(true);
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem("campusdrive_token");
    localStorage.removeItem("campusdrive_email");

    setToken("");
    setIsAuthenticated(false);
    setOrganizations([]);
    setSelectedOrg(null);
    setSelectedFile(null);
    setMembers([]);
    setRole("");
    setMessage("");
  }

  // ======================================
  // ORGANIZATIONS
  // ======================================

  async function fetchOrganizations() {
    try {
      const response = await fetch(`${API}/api/organizations`, {
        headers,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not load organizations");
      }

      setOrganizations(
        (Array.isArray(data) ? data : data.organizations || [])
          .map((item) => ({
            ...(item.organization || item.organizations || item),
            role: item.role || "member",
          }))
          .filter((item) => item.id)
      );
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function createOrganization(e) {
    e.preventDefault();

    if (!organizationName.trim()) return;

    try {
      const response = await fetch(`${API}/api/organizations`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: organizationName }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not create workspace");
      }

      setOrganizationName("");
      await fetchOrganizations();
      setMessage("Workspace created successfully");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function openOrganization(org) {
    if (!org?.id) {
      setMessage("Organization ID is missing. Please refresh and try again.");
      return;
    }

    try {
      const response = await fetch(
        `${API}/api/organizations/${org.id}`,
        { headers }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not open workspace");
      }

      const currentRole = data.role || org.role || "member";

      setSelectedOrg(data.organization || org);
      setRole(currentRole);
      setCurrentFolder(null);
      setFolderStack([]);
      setMembers([]);

      await fetchWorkspaceContents(org.id, null);

      if (["owner", "admin"].includes(currentRole)) {
        await fetchMembers(org.id);
      }

      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  }

  // ======================================
  // MEMBER MANAGEMENT
  // ======================================

  async function fetchMembers(orgId = selectedOrg?.id) {
    if (!orgId) return;

    setMembersLoading(true);

    try {
      const response = await fetch(
        `${API}/api/organizations/${orgId}/members`,
        { headers }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not load members");
      }

      setMembers(Array.isArray(data) ? data : []);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setMembersLoading(false);
    }
  }

  async function changeMemberRole(member, newRole) {
    if (!selectedOrg || !member?.user_id || !newRole) return;

    if (member.role === newRole) return;

    setUpdatingMember(member.user_id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/members/${member.user_id}/role`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ role: newRole }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not update member role");
      }

      setMessage("Member role updated successfully");
      await fetchMembers();
    } catch (error) {
      setMessage(error.message);
      await fetchMembers();
    } finally {
      setUpdatingMember(null);
    }
  }

  async function removeMember(member) {
    if (!selectedOrg || !member?.user_id) return;

    const confirmed = window.confirm(
      `Are you sure you want to remove this member (${member.user_id})?`
    );

    if (!confirmed) return;

    setUpdatingMember(member.user_id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/members/${member.user_id}`,
        {
          method: "DELETE",
          headers,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not remove member");
      }

      setMessage("Member removed successfully");
      await fetchMembers();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUpdatingMember(null);
    }
  }

  // ======================================
  // FOLDERS AND FILES
  // ======================================

  async function fetchWorkspaceContents(orgId, folderId) {
    const folderQuery = folderId
      ? `?parentId=${encodeURIComponent(folderId)}`
      : "";

    const fileQuery = folderId
      ? `?folderId=${encodeURIComponent(folderId)}`
      : "";

    const [folderResponse, fileResponse] = await Promise.all([
      fetch(
        `${API}/api/organizations/${orgId}/folders${folderQuery}`,
        { headers }
      ),
      fetch(
        `${API}/api/organizations/${orgId}/files${fileQuery}`,
        { headers }
      ),
    ]);

    const folderData = await folderResponse.json();
    const fileData = await fileResponse.json();

    if (!folderResponse.ok) {
      throw new Error(folderData.error || "Could not load folders");
    }

    if (!fileResponse.ok) {
      throw new Error(fileData.error || "Could not load files");
    }

    setFolders(Array.isArray(folderData) ? folderData : []);
    setFiles(Array.isArray(fileData) ? fileData : []);
  }

  async function createFolder(e) {
    e.preventDefault();

    if (!folderName.trim() || !selectedOrg) return;

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/folders`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            name: folderName,
            parentFolderId: currentFolder?.id || null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not create folder");
      }

      setFolderName("");
      await fetchWorkspaceContents(
        selectedOrg.id,
        currentFolder?.id || null
      );
      setMessage("Folder created successfully");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function openFolder(folder) {
    setFolderStack((previous) => [
      ...previous,
      currentFolder,
    ]);

    setCurrentFolder(folder);
    await fetchWorkspaceContents(selectedOrg.id, folder.id);
  }

  async function goBackFolder() {
    const previousFolder = folderStack[folderStack.length - 1] || null;

    setFolderStack((previous) => previous.slice(0, -1));
    setCurrentFolder(previousFolder);

    await fetchWorkspaceContents(
      selectedOrg.id,
      previousFolder?.id || null
    );
  }

  async function backToDashboard() {
    setSelectedOrg(null);
    setCurrentFolder(null);
    setFolderStack([]);
    setRole("");
    setMembers([]);
    await fetchOrganizations();
  }

  // ======================================
  // UPLOAD FILE
  // ======================================

  async function handleFileUpload() {
    if (!selectedFile || !selectedOrg) return;

    if (!canUpload) {
      setMessage("You do not have permission to upload files");
      return;
    }

    if (selectedFile.size > 10 * 1024 * 1024) {
      setMessage("Maximum file size is 10 MB");
      return;
    }

    setUploading(true);
    setMessage("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      if (currentFolder?.id) {
        formData.append("folderId", currentFolder.id);
      }

      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/files/upload`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload failed");
      }

      setSelectedFile(null);
      await fetchWorkspaceContents(
        selectedOrg.id,
        currentFolder?.id || null
      );

      setMessage("File uploaded successfully");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUploading(false);
    }
  }

  // ======================================
  // SECURE DOWNLOAD
  // ======================================

  async function downloadFile(file) {
    if (!selectedOrg || !file?.id) return;

    setActiveFileId(file.id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/files/${file.id}/download`,
        { headers }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Download failed");
      }

      if (!data.url) {
        throw new Error("Download link was not generated");
      }

      const link = document.createElement("a");
      link.href = data.url;
      link.download = file.name || "download";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();

      setMessage("Download started");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setActiveFileId(null);
    }
  }

  // ======================================
  // SECURE DELETE
  // ======================================

  async function deleteFile(file) {
    if (!selectedOrg || !file?.id) return;

    const canDelete =
      ["owner", "admin"].includes(role) ||
      (role === "member" && file.uploaded_by === getCurrentUserId());

    if (!canDelete) {
      setMessage("You do not have permission to delete this file");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to permanently delete "${file.name}"?`
    );

    if (!confirmed) return;

    setActiveFileId(file.id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/files/${file.id}`,
        {
          method: "DELETE",
          headers,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not delete file");
      }

      setFiles((previous) =>
        previous.filter((item) => item.id !== file.id)
      );

      setMessage("File deleted successfully");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setActiveFileId(null);
    }
  }

  // The JWT is not decoded on the client. Use the authenticated
  // user's ID from the stored user object when available.
  function getCurrentUserId() {
    try {
      const payload = token.split(".")[1];
      if (!payload) return null;

      const decoded = JSON.parse(
        atob(payload.replace(/-/g, "+").replace(/_/g, "/"))
      );

      return decoded.sub || null;
    } catch {
      return null;
    }
  }

  // ======================================
  // INITIAL LOAD
  // ======================================

  useEffect(() => {
    if (isAuthenticated && token) {
      fetchOrganizations();
    }
  }, [isAuthenticated, token]);

  // ======================================
  // LOGIN / REGISTER SCREEN
  // ======================================

  if (!isAuthenticated) {
    return (
      <div className="auth-layout">
        <div className="auth-card">
          <div className="brand">
            <div className="brand-logo">CD</div>
            <h1>CampusDrive</h1>
          </div>

          <h2>{isLogin ? "Welcome back" : "Create your account"}</h2>

          <p>
            {isLogin
              ? "Sign in to access your organization workspace."
              : "Create an account to get started with CampusDrive."}
          </p>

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

          <form onSubmit={handleAuth}>
            {!isLogin && (
              <input
                type="text"
                placeholder="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            )}

            <input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <button type="submit" disabled={loading}>
              {loading
                ? "Please wait..."
                : isLogin
                ? "Sign in"
                : "Create account"}
            </button>
          </form>

          {message && <p className="message">{message}</p>}
        </div>
      </div>
    );
  }

  // ======================================
  // MAIN APPLICATION
  // ======================================

  return (
    <div className="app-container">
      <header className="navbar">
        <div className="brand">
          <div className="brand-logo">CD</div>
          <h2>CampusDrive</h2>
        </div>

        <div className="navbar-right">
          <span>{email}</span>
          <button onClick={handleLogout}>Logout</button>
        </div>
      </header>

      <main className="dashboard">
        {message && (
          <div className="message">
            {message}
            <button
              type="button"
              onClick={() => setMessage("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        {!selectedOrg ? (
          <>
            <div className="dashboard-heading">
              <div>
                <h1>Your workspaces</h1>
                <p>Manage your organization's files and folders.</p>
              </div>
            </div>

            <form className="create-workspace" onSubmit={createOrganization}>
              <input
                type="text"
                placeholder="Enter workspace name"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                required
              />
              <button type="submit">Create workspace</button>
            </form>

            <div className="workspace-grid">
              {organizations.map((org) => (
                <button
                  className="workspace-card"
                  key={org.id}
                  onClick={() => openOrganization(org)}
                >
                  <div className="workspace-icon">▣</div>
                  <h3>{org.name}</h3>
                  <span>{org.role || "Member"}</span>
                  <p>Open workspace →</p>
                </button>
              ))}
            </div>

            {organizations.length === 0 && (
              <p className="empty-state">
                No workspaces yet. Create your first workspace.
              </p>
            )}
          </>
        ) : (
          <>
            <div className="workspace-header">
              <button onClick={backToDashboard}>
                ← All workspaces
              </button>

              <div>
                <h1>{selectedOrg.name}</h1>
                <p>
                  Your role: <strong>{role.toUpperCase()}</strong>
                </p>
              </div>
            </div>

            <section className="workspace-content">
              <div className="section-heading">
                <div>
                  <h2>Folders and files</h2>
                  <p>
                    {currentFolder
                      ? `Inside: ${currentFolder.name}`
                      : "Workspace root"}
                  </p>
                </div>

                {currentFolder && (
                  <button onClick={goBackFolder}>← Back</button>
                )}
              </div>

              {canCreateFolders && (
                <form className="create-folder" onSubmit={createFolder}>
                  <input
                    type="text"
                    placeholder="New folder name"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    required
                  />
                  <button type="submit">Create folder</button>
                </form>
              )}

              {canUpload && (
                <div className="upload-section">
                  <input
                    type="file"
                    onChange={(e) =>
                      setSelectedFile(e.target.files?.[0] || null)
                    }
                  />

                  <button
                    onClick={handleFileUpload}
                    disabled={!selectedFile || uploading}
                  >
                    {uploading ? "Uploading..." : "Upload file"}
                  </button>

                  <small>Maximum file size: 10 MB</small>
                </div>
              )}

              <div className="folder-grid">
                {folders.map((folder) => (
                  <button
                    className="folder-card"
                    key={folder.id}
                    onClick={() => openFolder(folder)}
                  >
                    <span className="folder-icon">📁</span>
                    <span>{folder.name}</span>
                  </button>
                ))}
              </div>

              <div className="file-section">
                <h3>Files</h3>

                {files.length === 0 ? (
                  <p className="empty-state">
                    No files in this folder yet.
                  </p>
                ) : (
                  <div className="file-list">
                    {files.map((file) => {
                      const canDeleteThisFile =
                        ["owner", "admin"].includes(role) ||
                        (role === "member" &&
                          file.uploaded_by === getCurrentUserId());

                      return (
                        <div className="file-row" key={file.id}>
                          <div className="file-info">
                            <span className="file-icon">📄</span>
                            <div>
                              <strong>{file.name}</strong>
                              <small>
                                {(
                                  (Number(file.file_size) || 0) / 1024
                                ).toFixed(1)}{" "}
                                KB
                              </small>
                            </div>
                          </div>

                          <div className="file-actions">
                            <button
                              type="button"
                              onClick={() => downloadFile(file)}
                              disabled={activeFileId === file.id}
                            >
                              {activeFileId === file.id
                                ? "Please wait..."
                                : "Download"}
                            </button>

                            {canDeleteThisFile && (
                              <button
                                type="button"
                                className="delete-button"
                                onClick={() => deleteFile(file)}
                                disabled={activeFileId === file.id}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ======================================
                  MEMBER MANAGEMENT
                  OWNER / ADMIN ONLY
              ====================================== */}

              {canManageMembers && (
                <div className="file-section">
                  <div className="section-heading">
                    <div>
                      <h2>Team members</h2>
                      <p>
                        Manage organization access and member roles.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => fetchMembers()}
                      disabled={membersLoading}
                    >
                      {membersLoading ? "Loading..." : "Refresh"}
                    </button>
                  </div>

                  {membersLoading ? (
                    <p className="empty-state">Loading members...</p>
                  ) : members.length === 0 ? (
                    <p className="empty-state">
                      No members found.
                    </p>
                  ) : (
                    <div className="file-list">
                      {members.map((member) => (
                        <div
                          className="file-row"
                          key={member.user_id}
                        >
                          <div className="file-info">
                            <span className="file-icon">👤</span>
                            <div>
                              <strong>
                                {member.user_id === getCurrentUserId()
                                  ? "You"
                                  : member.user_id}
                              </strong>
                              <small>
                                Current role: {member.role}
                              </small>
                            </div>
                          </div>

                          <div className="file-actions">
                            {member.role !== "owner" &&
                              member.user_id !== getCurrentUserId() && (
                                <>
                                  <select
                                    value={member.role}
                                    disabled={
                                      updatingMember === member.user_id ||
                                      (role === "admin" &&
                                        member.role === "admin")
                                    }
                                    onChange={(e) =>
                                      changeMemberRole(
                                        member,
                                        e.target.value
                                      )
                                    }
                                  >
                                    {role === "owner" && (
                                      <option value="admin">Admin</option>
                                    )}
                                    <option value="member">Member</option>
                                    <option value="viewer">Viewer</option>
                                  </select>

                                  <button
                                    type="button"
                                    className="delete-button"
                                    disabled={
                                      updatingMember === member.user_id ||
                                      (role === "admin" &&
                                        member.role === "admin")
                                    }
                                    onClick={() => removeMember(member)}
                                  >
                                    Remove
                                  </button>
                                </>
                              )}

                            {member.role === "owner" && (
                              <span>Workspace owner</span>
                            )}

                            {member.user_id === getCurrentUserId() &&
                              member.role !== "owner" && (
                                <span>You</span>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

export default App;
