
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const supabase = require("./supabase");
const createAuthClient = require("./auth");
const authMiddleware = require("./middleware/authMiddleware");

const organizationRoutes = require("./routes/organizationRoutes");
const fileRoutes = require("./routes/fileRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// ======================================
// ROLE-BASED ACCESS CONTROL
// ======================================

const ROLES = {
  OWNER: "owner",
  ADMIN: "admin",
  MEMBER: "member",
  VIEWER: "viewer",
};

async function checkMembership(req, res, next) {
  try {
    const organizationId = req.params.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "Organization ID is missing",
      });
    }

    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
      });
    }

    const { data: membership, error } = await supabase
      .from("members")
      .select("organization_id, user_id, role")
      .eq("organization_id", organizationId)
      .eq("user_id", req.user.id)
      .maybeSingle();

    if (error) {
      console.error("Membership check error:", error);
      return res.status(500).json({
        error: "Membership check failed",
      });
    }

    if (!membership) {
      return res.status(403).json({
        error: "You are not a member of this organization",
      });
    }

    req.membership = membership;
    next();
  } catch (error) {
    console.error("Membership exception:", error);
    return res.status(500).json({
      error: "Membership check failed",
    });
  }
}

function allowRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.membership) {
      return res.status(403).json({
        error: "Membership not verified",
      });
    }

    if (!allowedRoles.includes(req.membership.role)) {
      return res.status(403).json({
        error: "You do not have permission to perform this action",
      });
    }

    next();
  };
}

// ======================================
// HOME AND HEALTH
// ======================================

app.get("/", (req, res) => {
  res.json({
    message: "CampusDrive API is running",
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    service: "CampusDrive Backend",
  });
});

// ======================================
// AUTHENTICATION
// ======================================

app.post("/api/auth/register", async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({
        error: "Full name, email and password are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        error: "Password must contain at least 6 characters",
      });
    }

    const authClient = createAuthClient();

    const { data, error } = await authClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      return res.status(400).json({
        error: error.message,
      });
    }

    return res.status(201).json({
      message: "Registration successful",
      user: data.user,
      session: data.session,
      token: data.session?.access_token || null,
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({
      error: "Registration failed",
    });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required",
      });
    }

    const authClient = createAuthClient();

    const { data, error } =
      await authClient.auth.signInWithPassword({
        email,
        password,
      });

    if (error) {
      return res.status(401).json({
        error: error.message,
      });
    }

    return res.json({
      message: "Login successful",
      user: data.user,
      token: data.session.access_token,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      error: "Login failed",
    });
  }
});

// ======================================
// ORGANIZATIONS
// ======================================

app.use("/api/organizations", organizationRoutes);

// ======================================
// FOLDER CREATION
// OWNER / ADMIN / MEMBER
// ======================================

app.post(
  "/api/organizations/:organizationId/folders",
  authMiddleware,
  checkMembership,
  allowRoles(
    ROLES.OWNER,
    ROLES.ADMIN,
    ROLES.MEMBER
  ),
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const { name, parentFolderId } = req.body;

      if (!name || !name.trim()) {
        return res.status(400).json({
          error: "Folder name is required",
        });
      }

      if (parentFolderId) {
        const { data: parent, error: parentError } =
          await supabase
            .from("folders")
            .select("id")
            .eq("id", parentFolderId)
            .eq("organization_id", organizationId)
            .maybeSingle();

        if (parentError || !parent) {
          return res.status(404).json({
            error: "Parent folder not found",
          });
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
        return res.status(500).json({
          error: error.message,
        });
      }

      return res.status(201).json({
        message: "Folder created successfully",
        folder: data,
      });
    } catch (error) {
      console.error("Create folder exception:", error);
      return res.status(500).json({
        error: "Internal server error",
      });
    }
  }
);

// ======================================
// GET FOLDERS
// ALL FOUR ROLES
// ======================================

app.get(
  "/api/organizations/:organizationId/folders",
  authMiddleware,
  checkMembership,
  allowRoles(
    ROLES.OWNER,
    ROLES.ADMIN,
    ROLES.MEMBER,
    ROLES.VIEWER
  ),
  async (req, res) => {
    try {
      const { organizationId } = req.params;
      const { parentId } = req.query;

      if (parentId) {
        const { data: parent, error: parentError } =
          await supabase
            .from("folders")
            .select("id")
            .eq("id", parentId)
            .eq("organization_id", organizationId)
            .maybeSingle();

        if (parentError || !parent) {
          return res.status(404).json({
            error: "Parent folder not found",
          });
        }
      }

      let query = supabase
        .from("folders")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", {
          ascending: true,
        });

      query = parentId
        ? query.eq("parent_folder_id", parentId)
        : query.is("parent_folder_id", null);

      const { data, error } = await query;

      if (error) {
        console.error("Get folders error:", error);
        return res.status(500).json({
          error: error.message,
        });
      }

      return res.json(data || []);
    } catch (error) {
      console.error("Get folders exception:", error);
      return res.status(500).json({
        error: "Internal server error",
      });
    }
  }
);

// ======================================
// FILE ROUTES
// ======================================

app.use(
  "/api/organizations/:organizationId/files",
  fileRoutes
);

// ======================================
// ERROR HANDLER
// ======================================

app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err);

  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: "Maximum file size is 10 MB",
    });
  }

  return res.status(500).json({
    error: "Internal server error",
  });
});

// ======================================
// START SERVER
// ======================================

app.listen(PORT, () => {
  console.log(
    `CampusDrive backend running on port ${PORT}`
  );
});
