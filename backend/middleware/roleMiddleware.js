const supabase = require("../supabase");

// Verify that the logged-in user belongs to this organization.
const requireMembership = async (req, res, next) => {
  try {
    const organizationId = req.params.organizationId;
    const userId = req.user?.id;

    if (!organizationId || !userId) {
      return res.status(400).json({
        message: "Organization ID or user ID is missing",
      });
    }

    const { data: membership, error } = await supabase
      .from("members")
      .select("organization_id, user_id, role")
      .eq("organization_id", organizationId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      console.error("Membership check error:", error);
      return res.status(500).json({ message: "Unable to verify membership" });
    }

    if (!membership) {
      return res.status(403).json({
        message: "You are not a member of this organization",
      });
    }

    req.membership = membership;
    next();
  } catch (error) {
    console.error("RBAC middleware error:", error);
    res.status(500).json({ message: "Permission check failed" });
  }
};

// Allow only the specified roles.
const allowRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.membership) {
      return res.status(403).json({ message: "Membership not verified" });
    }

    if (!allowedRoles.includes(req.membership.role)) {
      return res.status(403).json({
        message: "You do not have permission to perform this action",
      });
    }

    next();
  };
};

module.exports = {
  requireMembership,
  allowRoles,
};