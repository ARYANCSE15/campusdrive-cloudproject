
const express = require("express");
const router = express.Router();

const supabase = require("../supabase");
const authMiddleware = require("../middleware/authMiddleware");

router.use(authMiddleware);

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
        error: organizationError.message,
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
        error: memberError.message,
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
        error: error.message,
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
        error: organizationError.message,
      });
    }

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

module.exports = router;
