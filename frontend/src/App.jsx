import { useEffect, useRef, useState } from "react";
import "./App.css";
import WorkspacePanel from "./WorkspacePanel";
import PasswordReset from "./PasswordReset";
import {
  IconActivity,
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconChevronRight,
  IconCloud,
  IconCopy,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconFile,
  IconFileText,
  IconFolder,
  IconFolderPlus,
  IconHardDrive,
  IconHistory,
  IconImage,
  IconKey,
  IconLink,
  IconLogOut,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShare,
  IconShield,
  IconTrash,
  IconUpload,
  IconUsers,
  IconX,
} from "./Icons";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

// The reset email returns here with details after "#" in the URL
const linkParams = new URLSearchParams(window.location.hash.slice(1));

const VALID_TABS = new Set(["files", "overview", "members"]);

function readNavState() {
  const params = new URLSearchParams(window.location.search);
  const orgId = params.get("org") || "";
  const rawTab = params.get("tab") || "files";
  return { orgId, tab: VALID_TABS.has(rawTab) ? rawTab : "files" };
}

function writeNavState(orgId, tab = "files") {
  const params = new URLSearchParams(window.location.search);
  if (orgId) {
    params.set("org", orgId);
    params.set("tab", VALID_TABS.has(tab) ? tab : "files");
  } else {
    params.delete("org");
    params.delete("tab");
  }
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  window.history.replaceState(null, "", nextUrl);
}

function getFileExtension(name = "") {
  const parts = String(name).split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024).toFixed(1)} KB`;
}

function getInitials(text = "") {
  const cleaned = String(text).trim();
  if (!cleaned) return "W";
  const words = cleaned.split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function isErrorMessage(msg = "") {
  return /could not|failed|error|missing|permission|larger|denied|invalid/i.test(msg);
}

function isSuccessMessage(msg = "") {
  return /success|joined|started|updated|removed|created|uploaded|deleted/i.test(msg);
}

function FileTypeIcon({ name }) {
  const ext = getFileExtension(name);
  const isPdf = ext === "pdf";
  const isImage = ["png", "jpg", "jpeg", "webp"].includes(ext);

  return (
    <div className={`file-icon-tile ${isPdf ? "is-pdf" : ""}`}>
      {isImage ? (
        <IconImage width={16} height={16} />
      ) : isPdf || ext === "docx" || ext === "doc" ? (
        <IconFileText width={16} height={16} />
      ) : (
        <IconFile width={16} height={16} />
      )}
    </div>
  );
}

function App() {
  const [isLogin, setIsLogin] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(
    Boolean(localStorage.getItem("campusdrive_token"))
  );
  const [token, setToken] = useState(localStorage.getItem("campusdrive_token") || "");
  const [email, setEmail] = useState(localStorage.getItem("campusdrive_email") || "");

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(linkParams.get("error_description") || "");
  const [loading, setLoading] = useState(false);

  // Forgot / reset password
  const [recoveryToken] = useState(
    linkParams.get("type") === "recovery" ? linkParams.get("access_token") : ""
  );
  const [showReset, setShowReset] = useState(Boolean(recoveryToken));
  const [showPassword, setShowPassword] = useState(false);

  const [organizations, setOrganizations] = useState([]);
  const [organizationName, setOrganizationName] = useState("");
  const [workspaceSearch, setWorkspaceSearch] = useState("");
  const [selectedOrg, setSelectedOrg] = useState(null);
  const [role, setRole] = useState("");
  const [activeTab, setActiveTab] = useState(() => readNavState().tab);
  const [restoringWorkspace, setRestoringWorkspace] = useState(() =>
    Boolean(localStorage.getItem("campusdrive_token") && readNavState().orgId)
  );

  const [folders, setFolders] = useState([]);
  const [files, setFiles] = useState([]);
  const [folderName, setFolderName] = useState("");
  const [currentFolder, setCurrentFolder] = useState(null);
  const [folderStack, setFolderStack] = useState([]);

  const [selectedFile, setSelectedFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [activeFileId, setActiveFileId] = useState(null);
  const fileInputRef = useRef(null);

  // Sharing, joining and dashboard refresh
  const [inviteCode, setInviteCode] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshDashboard = () => setRefreshKey((key) => key + 1);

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
      const endpoint = isLogin ? "/api/auth/login" : "/api/auth/register";
      const body = isLogin ? { email, password } : { fullName, email, password };

      const response = await fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Authentication failed");

      if (!data.token) {
        setMessage("Registration successful. Verify your email, then sign in.");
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
    setPassword("");
    setActiveTab("files");
    setRestoringWorkspace(false);
    writeNavState(null);
  }

  // ======================================
  // ORGANIZATIONS
  // ======================================

  async function fetchOrganizations() {
    try {
      const response = await fetch(`${API}/api/organizations`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.message || "Could not load organizations");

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
      if (!response.ok) throw new Error(data.error || "Could not create workspace");

      setOrganizationName("");
      await fetchOrganizations();
      setMessage("Workspace created successfully");
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Join an existing workspace with its invite code
  async function joinOrganization(e) {
    e.preventDefault();
    try {
      const response = await fetch(`${API}/api/organizations/join`, {
        method: "POST",
        headers,
        body: JSON.stringify({ inviteCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not join");

      setInviteCode("");
      await fetchOrganizations();
      setMessage(`Joined ${data.organization.name}`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  // Create a 10-minute public link. It is shown once, because only its hash is stored.
  async function shareFile(file) {
    try {
      const response = await fetch(`${API}/api/files/${file.id}/share`, {
        method: "POST",
        headers,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not share file");

      setShareUrl(data.url);
      setCopiedShare(false);
      refreshDashboard();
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
      const response = await fetch(`${API}/api/organizations/${org.id}`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not open workspace");

      const currentRole = data.role || org.role || "member";

      setSelectedOrg(data.organization || org);
      setRole(currentRole);
      setActiveTab("files");
      writeNavState(org.id, "files");
      setCurrentFolder(null);
      setFolderStack([]);
      setMembers([]);
      setShareUrl("");
      setSelectedFile(null);
      setUploadError("");
      await fetchWorkspaceContents(org.id, null);

      if (["owner", "admin"].includes(currentRole)) await fetchMembers(org.id);
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  }

  function selectTab(tab) {
    setActiveTab(tab);
    if (selectedOrg?.id) writeNavState(selectedOrg.id, tab);
  }

  // ======================================
  // MEMBER MANAGEMENT
  // ======================================

  async function fetchMembers(orgId = selectedOrg?.id) {
    if (!orgId) return;
    setMembersLoading(true);

    try {
      const response = await fetch(`${API}/api/organizations/${orgId}/members`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load members");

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
        { method: "PATCH", headers, body: JSON.stringify({ role: newRole }) }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update member role");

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
    if (!window.confirm(`Are you sure you want to remove this member (${member.user_id})?`)) return;

    setUpdatingMember(member.user_id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/members/${member.user_id}`,
        { method: "DELETE", headers }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not remove member");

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
    const folderQuery = folderId ? `?parentId=${encodeURIComponent(folderId)}` : "";
    const fileQuery = folderId ? `?folderId=${encodeURIComponent(folderId)}` : "";

    const [folderResponse, fileResponse] = await Promise.all([
      fetch(`${API}/api/organizations/${orgId}/folders${folderQuery}`, { headers }),
      fetch(`${API}/api/organizations/${orgId}/files${fileQuery}`, { headers }),
    ]);

    const folderData = await folderResponse.json();
    const fileData = await fileResponse.json();

    if (!folderResponse.ok) throw new Error(folderData.error || "Could not load folders");
    if (!fileResponse.ok) throw new Error(fileData.error || "Could not load files");

    setFolders(Array.isArray(folderData) ? folderData : []);
    setFiles(Array.isArray(fileData) ? fileData : []);
  }

  async function createFolder(e) {
    e.preventDefault();
    if (!folderName.trim() || !selectedOrg) return;

    try {
      const response = await fetch(`${API}/api/organizations/${selectedOrg.id}/folders`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: folderName, parentFolderId: currentFolder?.id || null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not create folder");

      setFolderName("");
      await fetchWorkspaceContents(selectedOrg.id, currentFolder?.id || null);
      setMessage("Folder created successfully");
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function openFolder(folder) {
    setFolderStack((previous) => [...previous, currentFolder]);
    setCurrentFolder(folder);
    await fetchWorkspaceContents(selectedOrg.id, folder.id);
  }

  async function goBackFolder() {
    const previousFolder = folderStack[folderStack.length - 1] || null;
    setFolderStack((previous) => previous.slice(0, -1));
    setCurrentFolder(previousFolder);
    await fetchWorkspaceContents(selectedOrg.id, previousFolder?.id || null);
  }

  async function jumpToBreadcrumb(index) {
    if (index === -1) {
      setFolderStack([]);
      setCurrentFolder(null);
      await fetchWorkspaceContents(selectedOrg.id, null);
      return;
    }

    const target = folderStack[index];
    setFolderStack((previous) => previous.slice(0, index));
    setCurrentFolder(target || null);
    await fetchWorkspaceContents(selectedOrg.id, target?.id || null);
  }

  async function backToDashboard() {
    setSelectedOrg(null);
    setCurrentFolder(null);
    setFolderStack([]);
    setRole("");
    setMembers([]);
    setShareUrl("");
    setUploadError("");
    setActiveTab("files");
    writeNavState(null);
    await fetchOrganizations();
  }

  // ======================================
  // UPLOAD FILE
  // ======================================

  function clearSelectedFile() {
    setSelectedFile(null);
    setUploadError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleFileUpload() {
    if (!selectedFile || !selectedOrg) return;

    if (!canUpload) {
      const msg = "You do not have permission to upload files";
      setUploadError(msg);
      setMessage(msg);
      return;
    }

    if (selectedFile.size > 30 * 1024 * 1024) {
      const msg = "File is larger than the whole 15 MB quota";
      setUploadError(msg);
      setMessage(msg);
      return;
    }

    setUploading(true);
    setUploadError("");
    setMessage("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (currentFolder?.id) formData.append("folderId", currentFolder.id);

      const response = await fetch(`${API}/api/organizations/${selectedOrg.id}/files/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      const rawText = await response.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Upload failed (${response.status}): unexpected server response`);
      }

      if (!response.ok) {
        throw new Error(data.error || `Upload failed (${response.status})`);
      }

      clearSelectedFile();
      await fetchWorkspaceContents(selectedOrg.id, currentFolder?.id || null);
      setMessage("File uploaded successfully");
      refreshDashboard();
    } catch (error) {
      console.error("File upload error:", error);
      const errMsg = error?.message || "Upload failed";
      setUploadError(errMsg);
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      setSelectedFile(droppedFile);
      setUploadError("");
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
      if (!response.ok) throw new Error(data.error || "Download failed");
      if (!data.url) throw new Error("Download link was not generated");

      const link = document.createElement("a");
      link.href = data.url;
      link.download = file.name || "download";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();

      setMessage("Download started");
      refreshDashboard();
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

    if (!window.confirm(`Are you sure you want to permanently delete "${file.name}"?`)) return;

    setActiveFileId(file.id);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/organizations/${selectedOrg.id}/files/${file.id}`,
        { method: "DELETE", headers }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete file");

      setFiles((previous) => previous.filter((item) => item.id !== file.id));
      setMessage("File deleted successfully");
      setShareUrl("");
      refreshDashboard();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setActiveFileId(null);
    }
  }

  // Read the user ID from the token (for display only; the server does the real checks)
  function getCurrentUserId() {
    try {
      const payload = token.split(".")[1];
      if (!payload) return null;
      return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).sub || null;
    } catch {
      return null;
    }
  }

  function copyShareLink() {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  }

  function copyOrgInvite() {
    if (!selectedOrg?.invite_code) return;
    navigator.clipboard.writeText(selectedOrg.invite_code);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 1800);
  }

  // ======================================
  // INITIAL LOAD
  // ======================================

  useEffect(() => {
    if (!isAuthenticated || !token) return;
    let cancelled = false;
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const { orgId, tab } = readNavState();

    const loadOrgs = fetch(`${API}/api/organizations`, { headers: authHeaders }).then(
      async (response) => {
        const data = await response.json();
        if (response.status === 401) {
          if (!cancelled) {
            localStorage.removeItem("campusdrive_token");
            localStorage.removeItem("campusdrive_email");
            setToken("");
            setIsAuthenticated(false);
            setSelectedOrg(null);
            setRestoringWorkspace(false);
            writeNavState(null);
            setMessage("Your session expired. Please sign in again.");
          }
          return;
        }
        if (!response.ok) throw new Error(data.error || data.message || "Could not load organizations");
        if (cancelled) return;
        setOrganizations(
          (Array.isArray(data) ? data : data.organizations || [])
            .map((item) => ({
              ...(item.organization || item.organizations || item),
              role: item.role || "member",
            }))
            .filter((item) => item.id)
        );
      }
    );

    const restoreOrg = orgId
      ? (async () => {
          try {
            const response = await fetch(`${API}/api/organizations/${orgId}`, {
              headers: authHeaders,
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Could not restore workspace");

            const currentRole = data.role || "member";
            const [folderRes, fileRes] = await Promise.all([
              fetch(`${API}/api/organizations/${orgId}/folders`, { headers: authHeaders }),
              fetch(`${API}/api/organizations/${orgId}/files`, { headers: authHeaders }),
            ]);
            const folderData = await folderRes.json();
            const fileData = await fileRes.json();

            let memberData = [];
            if (["owner", "admin"].includes(currentRole)) {
              const memberRes = await fetch(`${API}/api/organizations/${orgId}/members`, {
                headers: authHeaders,
              });
              const parsedMembers = await memberRes.json();
              if (memberRes.ok && Array.isArray(parsedMembers)) memberData = parsedMembers;
            }

            if (cancelled) return;
            const safeTab =
              tab === "members" && !["owner", "admin"].includes(currentRole) ? "files" : tab;

            setSelectedOrg(data.organization || { id: orgId, name: "Workspace" });
            setRole(currentRole);
            setFolders(Array.isArray(folderData) ? folderData : []);
            setFiles(Array.isArray(fileData) ? fileData : []);
            setMembers(memberData);
            setActiveTab(safeTab);
            writeNavState(orgId, safeTab);
          } catch {
            if (!cancelled) writeNavState(null);
          } finally {
            if (!cancelled) setRestoringWorkspace(false);
          }
        })()
      : Promise.resolve();

    Promise.all([loadOrgs, restoreOrg]).catch((error) => {
      if (!cancelled) setMessage(error.message);
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, token]);

  // ======================================
  // FORGOT / RESET PASSWORD SCREEN
  // ======================================

  if (showReset) {
    return (
      <PasswordReset
        api={API}
        token={recoveryToken}
        onBack={() => {
          window.history.replaceState(null, "", window.location.pathname); // remove the token
          setShowReset(false);
        }}
      />
    );
  }

  // ======================================
  // LOGIN / REGISTER SCREEN
  // ======================================

  if (!isAuthenticated) {
    return (
      <div className="auth-layout landing">
        {/* LEFT INFORMATION PANEL */}
        <section className="hero">
          <div className="brand">
            <div className="brand-logo">CD</div>
            <span className="brand-name">CampusDrive</span>
          </div>

          <div className="hero-content">
            <div className="hero-tag">
              <span className="hero-tag-dot" />
              Your club. Your department. Your files.
            </div>

            <h1>
              Files for your club
              <br />
              or <span>department.</span>
            </h1>

            <p className="hero-description">
              A multi-tenant SaaS file vault for ABES clubs and departments.
              Store, organize, and share important files from one clean workspace.
            </p>

            <div className="modules">
              <div className="module-card">
                <div className="module-icon">
                  <IconCloud width={16} height={16} />
                </div>
                <h3>Cloud Object Storage</h3>
                <p>Upload, list, download, and delete files in private cloud storage.</p>
              </div>

              <div className="module-card">
                <div className="module-icon">
                  <IconUsers width={16} height={16} />
                </div>
                <h3>Role-Based Access</h3>
                <p>Create a workspace and invite members securely via invite codes.</p>
              </div>

              <div className="module-card">
                <div className="module-icon">
                  <IconHistory width={16} height={16} />
                </div>
                <h3>File Versioning</h3>
                <p>Keep up to 3 versions of every file automatically.</p>
              </div>

              <div className="module-card">
                <div className="module-icon">
                  <IconLink width={16} height={16} />
                </div>
                <h3>Temporary Sharing</h3>
                <p>Generate signed share links that expire after 10 minutes.</p>
              </div>
            </div>

            <div className="storage-banner">
              <div className="storage-banner-icon">
                <IconHardDrive width={16} height={16} />
              </div>
              <div>
                <strong>15 MB Storage Quota</strong>
                <span>Dedicated storage allocation for each workspace.</span>
              </div>
            </div>

            <div className="supported-info">
              <span className="supported-label">Allowed formats</span>
              <div className="format-list">
                <span>PDF</span>
                <span>PNG</span>
                <span>JPG</span>
                <span>JPEG</span>
                <span>DOCX</span>
              </div>
            </div>
          </div>

          <div className="hero-footer">CampusDrive · ABES Clubs and Departments</div>
        </section>

        {/* RIGHT LOGIN / REGISTER CARD */}
        <div className="auth-card">
          <div className="auth-card-header">
            <div className="brand">
              <div className="brand-logo">CD</div>
              <span className="brand-name">CampusDrive</span>
            </div>
            <h2>{isLogin ? "Welcome back" : "Create your account"}</h2>
            <p>
              {isLogin
                ? "Sign in to access your club or department workspaces."
                : "Get started with your CampusDrive account in seconds."}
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

          <form className="auth-form" onSubmit={handleAuth}>
            {!isLogin && (
              <div className="form-field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="Enter your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="form-field">
              <label htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <div className="form-field-label-row">
                <label htmlFor="auth-password">Password</label>
                {isLogin && (
                  <button
                    type="button"
                    className="link-button"
                    style={{ fontSize: 12, color: "var(--text-muted)" }}
                    onClick={() => setShowReset(true)}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="password-input-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <IconEyeOff width={15} height={15} /> : <IconEye width={15} height={15} />}
                </button>
              </div>
            </div>

            <button type="submit" className="auth-submit" disabled={loading}>
              {loading ? "Please wait..." : isLogin ? "Sign in" : "Create account"}
              {!loading && <IconArrowRight width={15} height={15} />}
            </button>
          </form>

          {message && (
            <div className={`alert ${isErrorMessage(message) ? "alert-error" : isSuccessMessage(message) ? "alert-success" : ""}`}>
              <div className="alert-content">
                <IconAlert width={15} height={15} />
                <span>{message}</span>
              </div>
            </div>
          )}

          <div className="auth-bottom">
            {isLogin ? "New to CampusDrive?" : "Already have an account?"}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setIsLogin(!isLogin);
                setMessage("");
              }}
            >
              {isLogin ? "Create account" : "Sign in"}
            </button>
          </div>

          <div className="auth-security">
            <IconShield width={13} height={13} />
            <span>Private, role-scoped file access for your workspace</span>
          </div>
        </div>
      </div>
    );
  }

  // Filter workspaces on home screen
  const filteredOrganizations = organizations.filter((org) =>
    (org.name || "").toLowerCase().includes(workspaceSearch.trim().toLowerCase())
  );

  const alertTone = isErrorMessage(message)
    ? "alert-error"
    : isSuccessMessage(message)
      ? "alert-success"
      : "";

  const currentUserId = getCurrentUserId();

  // ======================================
  // MAIN APPLICATION
  // ======================================

  return (
    <div className="app-container">
      <header className="navbar">
        <div className="navbar-left">
          <button
            type="button"
            className="brand-button"
            onClick={() => {
              if (selectedOrg) backToDashboard();
            }}
            title={selectedOrg ? "Back to all workspaces" : "CampusDrive"}
          >
            <div className="brand-logo">CD</div>
            <span className="brand-name">CampusDrive</span>
          </button>

          {selectedOrg && (
            <>
              <span className="navbar-sep">
                <IconChevronRight width={14} height={14} />
              </span>
              <div className="navbar-crumb">
                <span className="navbar-crumb-name">{selectedOrg.name}</span>
                <span className="badge">{role}</span>
              </div>
            </>
          )}
        </div>

        <div className="navbar-right">
          <div className="user-pill" title={email}>
            <span className="user-avatar">{email ? email[0] : "U"}</span>
            <span className="user-email">{email}</span>
          </div>
          <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>
            <IconLogOut width={13} height={13} />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <main className="dashboard">
        {message && (
          <div className={`alert alert-toast ${alertTone}`} role="status">
            <div className="alert-content">
              {alertTone === "alert-success" ? (
                <IconCheck width={15} height={15} />
              ) : (
                <IconAlert width={15} height={15} />
              )}
              <span>{message}</span>
            </div>
            <button
              type="button"
              className="alert-close"
              onClick={() => setMessage("")}
              aria-label="Dismiss message"
            >
              <IconX width={14} height={14} />
            </button>
          </div>
        )}

        {restoringWorkspace && !selectedOrg ? (
          <div className="empty-state-box" style={{ marginTop: 24 }}>
            <div className="empty-state-icon">
              <IconRefresh width={18} height={18} />
            </div>
            <h3>Restoring workspace...</h3>
            <p>Loading your folders, files, and workspace settings.</p>
          </div>
        ) : !selectedOrg ? (
          <>
            {/* Workspaces Page Header */}
            <div className="page-header">
              <div className="page-header-text">
                <h1>Your workspaces</h1>
                <p>Manage your club or department files, folders, and team access.</p>
              </div>
              <div className="page-header-meta">
                <span className="badge badge-outline badge-mono">
                  {organizations.length} {organizations.length === 1 ? "workspace" : "workspaces"}
                </span>
              </div>
            </div>

            {/* Create & Join Action Cards */}
            <div className="workspace-actions-grid">
              <div className="action-card">
                <div className="action-card-header">
                  <div className="action-card-icon">
                    <IconPlus width={15} height={15} />
                  </div>
                  <div>
                    <h3>Create workspace</h3>
                    <p>Start a new vault for your club or department.</p>
                  </div>
                </div>
                <form className="inline-form" onSubmit={createOrganization}>
                  <input
                    type="text"
                    placeholder="e.g. HackHive, Design Club..."
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    required
                  />
                  <button type="submit">
                    <IconPlus width={14} height={14} />
                    Create
                  </button>
                </form>
              </div>

              <div className="action-card">
                <div className="action-card-header">
                  <div className="action-card-icon">
                    <IconKey width={15} height={15} />
                  </div>
                  <div>
                    <h3>Join workspace</h3>
                    <p>Enter an invite code shared by a workspace admin.</p>
                  </div>
                </div>
                <form className="inline-form" onSubmit={joinOrganization}>
                  <input
                    type="text"
                    className="mono"
                    placeholder="Enter invite code"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    required
                  />
                  <button type="submit" className="btn-secondary">
                    Join
                  </button>
                </form>
              </div>
            </div>

            {/* Workspaces List Header & Search */}
            <div className="list-section-bar">
              <div className="list-section-title">
                <h2>All workspaces</h2>
                <span className="tab-count">{filteredOrganizations.length}</span>
              </div>

              {organizations.length > 0 && (
                <div className="search-wrap">
                  <IconSearch width={14} height={14} />
                  <input
                    type="text"
                    placeholder="Filter workspaces..."
                    value={workspaceSearch}
                    onChange={(e) => setWorkspaceSearch(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* Workspaces Grid or Empty State */}
            {organizations.length === 0 ? (
              <div className="empty-state-box">
                <div className="empty-state-icon">
                  <IconFolder width={20} height={20} />
                </div>
                <h3>No workspaces yet</h3>
                <p>Create your first workspace above or join an existing one with an invite code.</p>
              </div>
            ) : filteredOrganizations.length === 0 ? (
              <div className="empty-state-box">
                <div className="empty-state-icon">
                  <IconSearch width={18} height={18} />
                </div>
                <h3>No matching workspaces</h3>
                <p>No workspace names match "{workspaceSearch}".</p>
              </div>
            ) : (
              <div className="workspace-grid">
                {filteredOrganizations.map((org) => (
                  <button
                    type="button"
                    className="workspace-card"
                    key={org.id}
                    onClick={() => openOrganization(org)}
                  >
                    <div>
                      <div className="workspace-card-top">
                        <div className="workspace-monogram">{getInitials(org.name)}</div>
                        <span className="badge">{org.role || "Member"}</span>
                      </div>
                      <div className="workspace-card-body">
                        <h3>{org.name}</h3>
                        <p>Private workspace vault</p>
                      </div>
                    </div>

                    <div className="workspace-card-footer">
                      <span>Open workspace</span>
                      <IconArrowRight width={14} height={14} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Workspace Detail Top Header */}
            <div className="workspace-top">
              <div className="back-link-row">
                <button type="button" className="btn-ghost btn-sm" onClick={backToDashboard} style={{ paddingLeft: 6 }}>
                  <IconArrowLeft width={14} height={14} />
                  All workspaces
                </button>
              </div>

              <div className="workspace-hero-row">
                <div className="workspace-identity">
                  <div className="workspace-monogram workspace-monogram-lg">
                    {getInitials(selectedOrg.name)}
                  </div>
                  <div className="workspace-title-block">
                    <h1>
                      {selectedOrg.name}
                      <span className="badge badge-dark">{role}</span>
                    </h1>
                    <p>Manage folders, files, sharing links, and workspace access.</p>
                  </div>
                </div>

                {selectedOrg.invite_code && (
                  <div className="invite-chip">
                    <span className="invite-chip-label">Invite</span>
                    <span className="invite-chip-code">{selectedOrg.invite_code}</span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm btn-icon"
                      onClick={copyOrgInvite}
                      title="Copy invite code"
                      aria-label="Copy invite code"
                    >
                      {copiedInvite ? <IconCheck width={13} height={13} /> : <IconCopy width={13} height={13} />}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Workspace Navigation Tabs */}
            <nav className="workspace-tabs" aria-label="Workspace sections">
              <button
                type="button"
                className={`workspace-tab ${activeTab === "files" ? "active" : ""}`}
                onClick={() => selectTab("files")}
              >
                <IconFolder width={15} height={15} />
                Files
                <span className="tab-count">{folders.length + files.length}</span>
              </button>

              <button
                type="button"
                className={`workspace-tab ${activeTab === "overview" ? "active" : ""}`}
                onClick={() => selectTab("overview")}
              >
                <IconActivity width={15} height={15} />
                Overview & Activity
              </button>

              {canManageMembers && (
                <button
                  type="button"
                  className={`workspace-tab ${activeTab === "members" ? "active" : ""}`}
                  onClick={() => selectTab("members")}
                >
                  <IconUsers width={15} height={15} />
                  Members
                  <span className="tab-count">{members.length}</span>
                </button>
              )}
            </nav>

            {/* ================= FILES TAB ================= */}
            {activeTab === "files" && (
              <div>
                {/* Breadcrumb bar */}
                <div className="files-toolbar">
                  <div className="breadcrumbs" aria-label="Folder navigation">
                    <button
                      type="button"
                      className={`breadcrumb-item ${!currentFolder ? "current" : ""}`}
                      onClick={() => currentFolder && jumpToBreadcrumb(-1)}
                    >
                      Root
                    </button>

                    {folderStack
                      .filter(Boolean)
                      .map((folder, idx) => (
                        <span key={folder.id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <span className="breadcrumb-sep">
                            <IconChevronRight width={13} height={13} />
                          </span>
                          <button
                            type="button"
                            className="breadcrumb-item"
                            onClick={() => jumpToBreadcrumb(idx + 1)}
                          >
                            {folder.name}
                          </button>
                        </span>
                      ))}

                    {currentFolder && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <span className="breadcrumb-sep">
                          <IconChevronRight width={13} height={13} />
                        </span>
                        <span className="breadcrumb-item current">{currentFolder.name}</span>
                      </span>
                    )}
                  </div>

                  {currentFolder && (
                    <button type="button" className="btn-secondary btn-sm" onClick={goBackFolder}>
                      <IconArrowLeft width={13} height={13} />
                      Up one folder
                    </button>
                  )}
                </div>

                {/* Upload & Create Folder Toolbar */}
                {(canUpload || canCreateFolders) && (
                  <div className="file-ops-grid">
                    {canUpload && (
                      <div className="upload-zone-wrap">
                        <div
                          className={`upload-dropzone ${isDragging ? "dragging" : ""}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                          }}
                          onDragLeave={() => setIsDragging(false)}
                          onDrop={handleDrop}
                        >
                          <input
                            ref={fileInputRef}
                            type="file"
                            className="hidden-file-input"
                            accept=".pdf,.png,.jpg,.jpeg,.docx"
                            onChange={(e) => {
                              setSelectedFile(e.target.files?.[0] || null);
                              setUploadError("");
                            }}
                          />

                          <div className="upload-dropzone-info">
                            <div className="upload-icon-box">
                              <IconUpload width={16} height={16} />
                            </div>
                            <div className="upload-text">
                              <strong>
                                {selectedFile ? selectedFile.name : "Upload a file"}
                              </strong>
                              <span>
                                {selectedFile
                                  ? formatFileSize(selectedFile.size)
                                  : "Drag & drop or choose · PDF, PNG, JPG, DOCX (15 MB quota)"}
                              </span>
                            </div>
                          </div>

                          <div className="upload-controls">
                            {selectedFile ? (
                              <>
                                <button
                                  type="button"
                                  className="btn-ghost btn-sm btn-icon"
                                  onClick={clearSelectedFile}
                                  disabled={uploading}
                                  aria-label="Clear selected file"
                                >
                                  <IconX width={14} height={14} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-sm"
                                  onClick={handleFileUpload}
                                  disabled={uploading}
                                >
                                  <IconUpload width={13} height={13} />
                                  {uploading ? "Uploading..." : "Upload"}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => fileInputRef.current?.click()}
                              >
                                Choose file
                              </button>
                            )}
                          </div>
                        </div>

                        {uploadError && (
                          <div className="upload-feedback" role="alert">
                            <IconAlert width={14} height={14} />
                            <span>{uploadError}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {canCreateFolders && (
                      <form className="new-folder-card" onSubmit={createFolder}>
                        <label htmlFor="new-folder-input">New folder</label>
                        <div className="inline-form">
                          <input
                            id="new-folder-input"
                            type="text"
                            placeholder="Folder name"
                            value={folderName}
                            onChange={(e) => setFolderName(e.target.value)}
                            required
                          />
                          <button type="submit" className="btn-secondary">
                            <IconFolderPlus width={14} height={14} />
                            Create
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* Active Created Share Link Banner */}
                {shareUrl && (
                  <div className="share-banner">
                    <div className="share-banner-left">
                      <div className="share-banner-icon">
                        <IconLink width={14} height={14} />
                      </div>
                      <div className="share-banner-text">
                        <strong>Temporary share link created (expires in 10 minutes)</strong>
                        <a href={shareUrl} target="_blank" rel="noopener noreferrer">
                          {shareUrl}
                        </a>
                      </div>
                    </div>
                    <div className="share-banner-actions">
                      <button type="button" className="btn-sm" onClick={copyShareLink}>
                        {copiedShare ? <IconCheck width={13} height={13} /> : <IconCopy width={13} height={13} />}
                        {copiedShare ? "Copied" : "Copy link"}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-sm btn-icon"
                        onClick={() => setShareUrl("")}
                        aria-label="Dismiss share link"
                      >
                        <IconX width={14} height={14} />
                      </button>
                    </div>
                  </div>
                )}

                {/* Folders Grid */}
                {folders.length > 0 && (
                  <div className="folders-section">
                    <div className="subsection-label">
                      <IconFolder width={12} height={12} />
                      Folders ({folders.length})
                    </div>
                    <div className="folder-grid">
                      {folders.map((folder) => (
                        <button
                          type="button"
                          className="folder-card"
                          key={folder.id}
                          onClick={() => openFolder(folder)}
                        >
                          <div className="folder-card-main">
                            <div className="folder-icon-tile">
                              <IconFolder width={15} height={15} />
                            </div>
                            <span className="folder-card-name">{folder.name}</span>
                          </div>
                          <IconChevronRight width={14} height={14} className="folder-card-chevron" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Files Table Card */}
                <div className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>
                        Files
                        <span className="tab-count">{files.length}</span>
                      </h3>
                      <p>{currentFolder ? `Inside "${currentFolder.name}"` : "Workspace root directory"}</p>
                    </div>
                  </div>

                  {files.length === 0 ? (
                    <div className="empty-inline">
                      No files in this folder yet.{canUpload ? " Upload a file above to get started." : ""}
                    </div>
                  ) : (
                    <div className="data-list">
                      {files.map((file) => {
                        const canDeleteThisFile =
                          ["owner", "admin"].includes(role) ||
                          (role === "member" && file.uploaded_by === currentUserId);
                        const ext = getFileExtension(file.name);

                        return (
                          <div className="data-row" key={file.id}>
                            <div className="file-info">
                              <FileTypeIcon name={file.name} />
                              <div className="file-meta">
                                <strong title={file.name}>{file.name}</strong>
                                <div className="file-meta-sub">
                                  {ext && <span className="file-ext-tag">{ext}</span>}
                                  <span className="mono">{formatFileSize(file.file_size)}</span>
                                </div>
                              </div>
                            </div>

                            <div className="file-actions">
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => downloadFile(file)}
                                disabled={activeFileId === file.id}
                              >
                                <IconDownload width={13} height={13} />
                                {activeFileId === file.id ? "Loading..." : "Download"}
                              </button>

                              {role !== "viewer" && (
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  onClick={() => shareFile(file)}
                                >
                                  <IconShare width={13} height={13} />
                                  Share
                                </button>
                              )}

                              {canDeleteThisFile && (
                                <button
                                  type="button"
                                  className="btn-danger btn-sm"
                                  onClick={() => deleteFile(file)}
                                  disabled={activeFileId === file.id}
                                >
                                  <IconTrash width={13} height={13} />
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
              </div>
            )}

            {/* ================= OVERVIEW & ACTIVITY TAB ================= */}
            {activeTab === "overview" && (
              <WorkspacePanel
                key={selectedOrg.id}
                api={API}
                token={token}
                orgId={selectedOrg.id}
                role={role}
                inviteCode={selectedOrg.invite_code}
                refreshKey={refreshKey}
              />
            )}

            {/* ================= MEMBERS TAB ================= */}
            {activeTab === "members" && canManageMembers && (
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3>
                      <IconUsers width={15} height={15} />
                      Team members
                      <span className="tab-count">{members.length}</span>
                    </h3>
                    <p>Manage workspace access levels and member roles.</p>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => fetchMembers()}
                    disabled={membersLoading}
                  >
                    <IconRefresh width={13} height={13} />
                    {membersLoading ? "Loading..." : "Refresh"}
                  </button>
                </div>

                {membersLoading ? (
                  <p className="empty-inline">Loading workspace members...</p>
                ) : members.length === 0 ? (
                  <p className="empty-inline">No members found.</p>
                ) : (
                  <div className="data-list">
                    {members.map((member) => {
                      const isMe = member.user_id === currentUserId;
                      const locked =
                        updatingMember === member.user_id ||
                        (role === "admin" && member.role === "admin");

                      return (
                        <div className="data-row" key={member.user_id}>
                          <div className="file-info">
                            <div className={`member-avatar ${isMe ? "is-me" : ""}`}>
                              {isMe ? "ME" : String(member.user_id || "U").slice(0, 2)}
                            </div>
                            <div className="file-meta">
                              <strong className={isMe ? "" : "member-id"}>
                                {isMe ? "You" : member.user_id}
                              </strong>
                              <div className="file-meta-sub">
                                <span className={`badge ${member.role === "owner" ? "badge-dark" : ""}`}>
                                  {member.role}
                                </span>
                                {isMe && <span>Current account</span>}
                              </div>
                            </div>
                          </div>

                          <div className="file-actions">
                            {member.role !== "owner" && !isMe ? (
                              <>
                                <select
                                  className="role-select"
                                  value={member.role}
                                  disabled={locked}
                                  onChange={(e) => changeMemberRole(member, e.target.value)}
                                  aria-label={`Change role for ${member.user_id}`}
                                >
                                  {role === "owner" && <option value="admin">Admin</option>}
                                  <option value="member">Member</option>
                                  <option value="viewer">Viewer</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn-danger btn-sm"
                                  disabled={locked}
                                  onClick={() => removeMember(member)}
                                >
                                  <IconTrash width={13} height={13} />
                                  Remove
                                </button>
                              </>
                            ) : member.role === "owner" ? (
                              <span className="badge badge-outline">Workspace owner</span>
                            ) : (
                              <span className="badge badge-outline">You</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
