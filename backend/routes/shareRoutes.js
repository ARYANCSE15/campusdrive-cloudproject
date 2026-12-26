// Share links: create, list, revoke and public download
const express = require("express");
const { randomBytes, createHash } = require("crypto");
const supabase = require("../supabase");
const auth = require("../middleware/authMiddleware");
const { requireMembership, allowRoles } = require("../middleware/roleMiddleware");
const logActivity = require("../services/activity");
const { BUCKET, SHARE_EXPIRY_MINUTES } = require("../config");

const router = express.Router();
const hash = (token) => createHash("sha256").update(token).digest("hex");

// Create a link (owner, admin, member)
router.post("/api/files/:fileId/share", auth, async (req, res) => {
  const { data: file } = await supabase
    .from("files")
    .select("id, name, organization_id")
    .eq("id", req.params.fileId)
    .maybeSingle();

  // Tenant isolation: outsiders get the same 404 as for a missing file
  const { data: member } = file
    ? await supabase
        .from("members")
        .select("role")
        .eq("organization_id", file.organization_id)
        .eq("user_id", req.user.id)
        .maybeSingle()
    : { data: null };

  if (!member) return res.status(404).json({ error: "File not found" });
  if (member.role === "viewer") {
    return res.status(403).json({ error: "Viewers cannot share files" });
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SHARE_EXPIRY_MINUTES * 60000).toISOString();
  const { error } = await supabase.from("share_links").insert({
    organization_id: file.organization_id,
    file_id: file.id,
    token_hash: hash(token),
    created_by: req.user.id,
    expires_at: expiresAt,
  });
  if (error) return res.status(500).json({ error: "Could not create share link" });

  await logActivity(file.organization_id, req.user, "share", file.name);
  res.status(201).json({ url: `${req.protocol}://${req.get("host")}/s/${token}`, expiresAt });
});

// Active links: owner and admin see all, members see their own
router.get(
  "/api/organizations/:organizationId/shares",
  auth,
  requireMembership,
  allowRoles("owner", "admin", "member"),
  async (req, res) => {
    let query = supabase
      .from("share_links")
      .select("id, expires_at, files(name)")
      .eq("organization_id", req.params.organizationId)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString());
    if (req.membership.role === "member") query = query.eq("created_by", req.user.id);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: "Could not load share links" });
    res.json(data);
  }
);

// Revoke a link
router.delete(
  "/api/organizations/:organizationId/shares/:shareId",
  auth,
  requireMembership,
  allowRoles("owner", "admin", "member"),
  async (req, res) => {
    let query = supabase
      .from("share_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", req.params.shareId)
      .eq("organization_id", req.params.organizationId); // never touch another tenant
    if (req.membership.role === "member") query = query.eq("created_by", req.user.id);

    const { data, error } = await query.select("files(name)");
    if (error || !data?.length) return res.status(404).json({ error: "Share link not found" });

    await logActivity(req.params.organizationId, req.user, "revoke", data[0].files?.name);
    res.json({ message: "Share link revoked" });
  }
);

// Public download. The file is streamed here, so expiry and revocation always apply.
router.get("/s/:token", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { data: link } = await supabase
    .from("share_links")
    .select("organization_id, expires_at, revoked_at, files(name, storage_path, mime_type)")
    .eq("token_hash", hash(req.params.token))
    .maybeSingle();

  if (!link) return res.status(404).json({ error: "This share link does not exist" });
  if (link.revoked_at) return res.status(410).json({ error: "This share link was revoked" });
  if (new Date(link.expires_at) <= new Date()) {
    return res.status(410).json({ error: "This share link has expired" });
  }

  const { data, error } = await supabase.storage.from(BUCKET).download(link.files.storage_path);
  if (error) return res.status(500).json({ error: "Could not download file" });

  await logActivity(link.organization_id, null, "download", link.files.name);
  res.attachment(link.files.name);
  res.type(link.files.mime_type);
  res.send(Buffer.from(await data.arrayBuffer()));
});

module.exports = router;
