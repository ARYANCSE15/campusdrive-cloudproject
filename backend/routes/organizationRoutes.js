
const express = require("express");
const router = express.Router();

const supabase = require("../supabase");
const authMiddleware = require("../middleware/authMiddleware");

router.use(authMiddleware);
const { QUOTA_BYTES } = require("../config");

// ======================================
// HELPERS
// ======================================

const VALID_ROLES = ["owner", "admin", "member", "viewer"];

async function getMembership(organizationId, userId) {
  return await supabase
    .from("members")
    .select("organization_id, user_id, role")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
}

async function verifyOrganizationAccess(req, res, allowedRoles = VALID_ROLES) {
  const { organizationId } = req.params;

  if (
    !organizationId ||
    organizationId === "undefined" ||
    organizationId === "null"
  ) {
    res.status(400).json({
      error: "Valid organization ID is required",
    });
    return null;
  }

  const { data: membership, error } = await getMembership(
    organizationId,
    req.user.id
  );

  if (error) {
    console.error("Membership check error:", error);
    res.status(500).json({
      error: "Unable to verify membership",
    });
    return null;
  }

  if (!membership) {
    res.status(403).json({
      error: "You are not a member of this organization",
    });
    return null;
  }

  if (!allowedRoles.includes(membership.role)) {
    res.status(403).json({
      error: "You do not have permission to perform this action",
    });
    return null;
  }

  return membership;
}

// ======================================
// CREATE ORGANIZATION
// ======================================

router.post("/", async (req, res) => {
  try {
    const { name } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        error: "Organization name is required",
      });
    }

    const userId = req.user.id;

    const { data: organization, error: organizationError } =
      await supabase
        .from("organizations")
        .insert([{ name: name.trim() }])
        .select()
        .single();

    if (organizationError) {
      console.error("Create organization error:", organizationError);
      return res.status(500).json({
        error: "Database request failed",
      });
    }

    const { error: memberError } = await supabase
      .from("members")
      .insert([
        {
          organization_id: organization.id,
          user_id: userId,
          role: "owner",
        },
      ]);

    if (memberError) {
      console.error("Create membership error:", memberError);

      await supabase
        .from("organizations")
        .delete()
        .eq("id", organization.id);

      return res.status(500).json({
        error: "Database request failed",
      });
    }

    return res.status(201).json({
      message: "Organization created successfully",
      organization,
      role: "owner",
    });
  } catch (error) {
    console.error("Create organization exception:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// GET ALL USER ORGANIZATIONS
// ======================================

router.get("/", async (req, res) => {
  try {
    const userId = req.user.id;

    const { data, error } = await supabase
      .from("members")
      .select(`
        role,
        organization_id,
        organizations (
          id,
          name,
          created_at
        )
      `)
      .eq("user_id", userId);

    if (error) {
      console.error("Get organizations error:", error);
      return res.status(500).json({
        error: "Database request failed",
      });
    }

    return res.status(200).json(data || []);
  } catch (error) {
    console.error("Get organizations exception:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// JOIN WITH INVITE CODE (new people join as "member")
// ======================================
router.post("/join", async (req, res) => {
  const code = String(req.body.inviteCode || "").trim().toLowerCase();
  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("invite_code", code)
    .maybeSingle();
  if (!organization) return res.status(404).json({ error: "Invalid invite code" });

  const { data: existing } = await getMembership(organization.id, req.user.id);
  if (existing) return res.status(409).json({ error: "You are already in this workspace" });

  const { error } = await supabase
    .from("members")
    .insert({ organization_id: organization.id, user_id: req.user.id, role: "member" });
  if (error) return res.status(500).json({ error: "Could not join workspace" });
  res.status(201).json({ organization });
});

// ======================================
// ACTIVITY LOG (owner, admin, member)
// ======================================
router.get("/:organizationId/activity", async (req, res) => {
  const membership = await verifyOrganizationAccess(req, res, ["owner", "admin", "member"]);
  if (!membership) return;
  const { data, error } = await supabase
    .from("activity_logs")
    .select("id, user_email, action, file_name, created_at")
    .eq("organization_id", req.params.organizationId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return res.status(500).json({ error: "Could not load activity" });
  res.json(data);
});

// ======================================
// GET SINGLE ORGANIZATION
// ======================================

router.get("/:organizationId", async (req, res) => {
  try {
    const membership = await verifyOrganizationAccess(
      req,
      res
    );

    if (!membership) return;

    const { organizationId } = req.params;

    const { data: organization, error: organizationError } =
      await supabase
        .from("organizations")
        .select("*")
        .eq("id", organizationId)
        .single();

    if (organizationError) {
      console.error("Get organization error:", organizationError);
      return res.status(500).json({
        error: "Database request failed",
      });
    }

    // Only owner and admin may see the invite code
    if (!["owner", "admin"].includes(membership.role)) delete organization.invite_code;

    return res.status(200).json({
      organization,
      role: membership.role,
    });
  } catch (error) {
    console.error("Get organization exception:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// GET ORGANIZATION MEMBERS
// OWNER / ADMIN
// GET /api/organizations/:organizationId/members
// ======================================

router.get("/:organizationId/members", async (req, res) => {
  try {
    const membership = await verifyOrganizationAccess(
      req,
      res,
      ["owner", "admin"]
    );

    if (!membership) return;

    const { organizationId } = req.params;

    const { data, error } = await supabase
      .from("members")
      .select("user_id, role")
      .eq("organization_id", organizationId)
      .order("role", { ascending: true });

    if (error) {
      console.error("Get members error:", error);
      return res.status(500).json({
        error: "Unable to load members",
      });
    }

    return res.json(data || []);
  } catch (error) {
    console.error("Get members exception:", error);
    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// CHANGE MEMBER ROLE
// OWNER / ADMIN
// PATCH /api/organizations/:organizationId/members/:memberUserId/role
// ======================================

router.patch(
  "/:organizationId/members/:memberUserId/role",
  async (req, res) => {
    try {
      const membership = await verifyOrganizationAccess(
        req,
        res,
        ["owner", "admin"]
      );

      if (!membership) return;

      const { organizationId, memberUserId } = req.params;
      const { role } = req.body;

      if (!["admin", "member", "viewer"].includes(role)) {
        return res.status(400).json({
          error: "Invalid role. Choose admin, member or viewer.",
        });
      }

      if (memberUserId === req.user.id) {
        return res.status(403).json({
          error: "You cannot change your own role",
        });
      }

      const { data: target, error: targetError } =
        await getMembership(organizationId, memberUserId);

      if (targetError) {
        console.error("Target member lookup error:", targetError);
        return res.status(500).json({
          error: "Unable to find member",
        });
      }

      if (!target) {
        return res.status(404).json({
          error: "Member not found",
        });
      }

      if (target.role === "owner") {
        return res.status(403).json({
          error: "The owner's role cannot be changed",
        });
      }

      // Admins cannot assign or modify admin privileges.
      if (membership.role === "admin") {
        if (role === "admin" || target.role === "admin") {
          return res.status(403).json({
            error: "Only the owner can manage admin roles",
          });
        }
      }

      const { data, error } = await supabase
        .from("members")
        .update({ role })
        .eq("organization_id", organizationId)
        .eq("user_id", memberUserId)
        .select("user_id, role")
        .single();

      if (error) {
        console.error("Update member role error:", error);
        return res.status(500).json({
          error: "Unable to update member role",
        });
      }

      return res.json({
        message: "Member role updated successfully",
        member: data,
      });
    } catch (error) {
      console.error("Role update exception:", error);
      return res.status(500).json({
        error: "Internal server error",
      });
    }
  }
);

// ======================================
// REMOVE ORGANIZATION MEMBER
// OWNER / ADMIN
// DELETE /api/organizations/:organizationId/members/:memberUserId
// ======================================

router.delete(
  "/:organizationId/members/:memberUserId",
  async (req, res) => {
    try {
      const membership = await verifyOrganizationAccess(
        req,
        res,
        ["owner", "admin"]
      );

      if (!membership) return;

      const { organizationId, memberUserId } = req.params;

      if (memberUserId === req.user.id) {
        return res.status(403).json({
          error: "You cannot remove yourself from the organization",
        });
      }

      const { data: target, error: targetError } =
        await getMembership(organizationId, memberUserId);

      if (targetError) {
        console.error("Member lookup error:", targetError);
        return res.status(500).json({
          error: "Unable to find member",
        });
      }

      if (!target) {
        return res.status(404).json({
          error: "Member not found",
        });
      }

      if (target.role === "owner") {
        return res.status(403).json({
          error: "The organization owner cannot be removed",
        });
      }

      if (membership.role === "admin" && target.role === "admin") {
        return res.status(403).json({
          error: "Admins cannot remove other admins",
        });
      }

      const { error } = await supabase
        .from("members")
        .delete()
        .eq("organization_id", organizationId)
        .eq("user_id", memberUserId);

      if (error) {
        console.error("Remove member error:", error);
        return res.status(500).json({
          error: "Unable to remove member",
        });
      }

      // A removed person's share links stop working too
      await supabase
        .from("share_links")
        .update({ revoked_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("created_by", memberUserId);

      return res.json({
        message: "Member removed successfully",
      });
    } catch (error) {
      console.error("Remove member exception:", error);
      return res.status(500).json({
        error: "Internal server error",
      });
    }
  }
);

// Required API route: GET /api/tenants/:organizationId/usage
router.usage = [
  authMiddleware,
  async (req, res) => {
    const membership = await verifyOrganizationAccess(req, res); // members of this tenant only
    if (!membership) return;
    const { data, error } = await supabase
      .from("files")
      .select("file_size")
      .eq("organization_id", req.params.organizationId);
    if (error) return res.status(500).json({ error: "Could not load usage" });

    const used = data.reduce((sum, file) => sum + Number(file.file_size), 0);
    res.json({ used, quota: QUOTA_BYTES, remaining: QUOTA_BYTES - used });
  },
];

module.exports = router;

