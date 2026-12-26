const express = require("express");
const cors = require("cors");
require("dotenv").config();

const supabase = require("./supabase");
const createAuthClient = require("./auth");
const authMiddleware = require("./middleware/authMiddleware");
// Role-based access control lives in one middleware file
const { requireMembership, allowRoles } = require("./middleware/roleMiddleware");

const organizationRoutes = require("./routes/organizationRoutes");
const fileRoutes = require("./routes/fileRoutes");
const shareRoutes = require("./routes/shareRoutes");

const app = express();
const PORT = process.env.PORT || 5000;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const ROLES = { OWNER: "owner", ADMIN: "admin", MEMBER: "member", VIEWER: "viewer" };

app.set("trust proxy", 1); // Render is behind a proxy: gives https in share URLs
app.use(cors({ origin: CLIENT_URL })); // only our own frontend may call the API
app.use(express.json({ limit: "2mb" }));

// ======================================
// HOME AND HEALTH
// ======================================

app.get("/", (req, res) => {
  res.json({ message: "CampusDrive API is running" });
});

// Format required by the problem statement
app.get("/health", (req, res) => {
  res.json({
    roll_no: process.env.ROLL_NO,
    problem: 3,
    commit: (process.env.RENDER_GIT_COMMIT || "local").slice(0, 7),
  });
});

// ======================================
// AUTHENTICATION
// ======================================

app.post("/api/auth/register", async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ error: "Full name, email and password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must contain at least 6 characters" });
    }

    const { data, error } = await createAuthClient().auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) return res.status(400).json({ error: error.message });

    return res.status(201).json({
      message: "Registration successful",
      user: data.user,
      session: data.session,
      token: data.session?.access_token || null,
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({ error: "Registration failed" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password });
    if (error) return res.status(401).json({ error: error.message });

    return res.json({
      message: "Login successful",
      user: data.user,
      token: data.session.access_token,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: "Login failed" });
  }
});

// Forgot password: email a reset link that returns to our frontend
app.post("/api/auth/forgot-password", async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required" });

  const { error } = await createAuthClient().auth.resetPasswordForEmail(email, {
    redirectTo: CLIENT_URL,
  });
  if (error) {
    console.error("Reset email error:", error.message);
    return res
      .status(error.status || 500)
      .json({ error: "Could not send the email. Try again later." });
  }
  // Same answer for every address, so nobody can check who is registered
  res.json({ message: "If that email is registered, a reset link has been sent." });
});

// Reset password using the token from the emailed link
app.post("/api/auth/reset-password", async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password || password.length < 6) {
    return res.status(400).json({ error: "Password must contain at least 6 characters" });
  }

  const { data, error } = await createAuthClient().auth.getUser(token); // is the token genuine?
  // "amr" says how the user signed in. A normal password login must not be able to reset.
  const methods = error
    ? []
    : JSON.parse(Buffer.from(token.split(".")[1], "base64url")).amr?.map((m) => m.method) || [];
  if (!methods.includes("otp") && !methods.includes("recovery")) {
    return res.status(401).json({ error: "This reset link is invalid or has expired" });
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(data.user.id, {
    password,
  });
  if (updateError) return res.status(400).json({ error: updateError.message });
  res.json({ message: "Password changed. You can sign in now." });
});

// ======================================
// ORGANIZATIONS, USAGE AND SHARE LINKS
// ======================================

app.use("/api/organizations", organizationRoutes);
app.get("/api/tenants/:organizationId/usage", organizationRoutes.usage);
app.use(shareRoutes);

// ======================================
// CREATE FOLDER (owner, admin, member)
// ======================================

app.post(
  "/api/organizations/:organizationId/folders",
  authMiddleware,
  requireMembership,
  allowRoles(ROLES.OWNER, ROLES.ADMIN, ROLES.MEMBER),
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const { name, parentFolderId } = req.body;

      if (!name || !name.trim()) {
        return res.status(400).json({ error: "Folder name is required" });
      }

      // The parent must belong to the same organization
      if (parentFolderId) {
        const { data: parent, error: parentError } = await supabase
          .from("folders")
          .select("id")
          .eq("id", parentFolderId)
          .eq("organization_id", organizationId)
          .maybeSingle();

        if (parentError || !parent) {
          return res.status(404).json({ error: "Parent folder not found" });
        }
      }

      const { data, error } = await supabase
        .from("folders")
        .insert([
          {
            organization_id: organizationId,
            name: name.trim(),
            parent_folder_id: parentFolderId || null,
            created_by: req.user.id,
          },
        ])
        .select()
        .single();

      if (error) {
        console.error("Create folder error:", error);
        return res.status(500).json({ error: "Database request failed" });
      }

      return res.status(201).json({ message: "Folder created successfully", folder: data });
    } catch (error) {
      console.error("Create folder exception:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ======================================
// GET FOLDERS (all four roles)
// ======================================

app.get(
  "/api/organizations/:organizationId/folders",
  authMiddleware,
  requireMembership,
  allowRoles(ROLES.OWNER, ROLES.ADMIN, ROLES.MEMBER, ROLES.VIEWER),
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const { parentId } = req.query;

      if (parentId) {
        const { data: parent, error: parentError } = await supabase
          .from("folders")
          .select("id")
          .eq("id", parentId)
          .eq("organization_id", organizationId)
          .maybeSingle();

        if (parentError || !parent) {
          return res.status(404).json({ error: "Parent folder not found" });
        }
      }

      let query = supabase
        .from("folders")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: true });

      query = parentId
        ? query.eq("parent_folder_id", parentId)
        : query.is("parent_folder_id", null);

      const { data, error } = await query;

      if (error) {
        console.error("Get folders error:", error);
        return res.status(500).json({ error: "Database request failed" });
      }

      return res.json(data || []);
    } catch (error) {
      console.error("Get folders exception:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }
);

// ======================================
// FILE ROUTES
// ======================================

app.use("/api/organizations/:organizationId/files", fileRoutes);

// ======================================
// ERROR HANDLER
// ======================================

app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err);

  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is larger than the whole 15 MB quota" });
  }

  return res.status(500).json({ error: "Internal server error" });
});

// ======================================
// START SERVER
// ======================================

app.listen(PORT, () => {
  console.log(`CampusDrive backend running on port ${PORT}`);
});