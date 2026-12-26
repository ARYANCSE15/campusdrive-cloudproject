const supabase = require("../supabase");

// Record one action. A logging failure is reported but never breaks the request.
async function logActivity(organizationId, user, action, fileName) {
  const { error } = await supabase.from("activity_logs").insert({
    organization_id: organizationId,
    user_id: user?.id || null,
    user_email: user?.email || "Public share link",
    action,
    file_name: fileName,
  });
  if (error) console.error("Activity log error:", error);
}

module.exports = logActivity;
