
const express = require("express");
const multer = require("multer");
const { randomUUID } = require("crypto");

const router = express.Router({ mergeParams: true });

const supabase = require("../supabase");
const authMiddleware = require("../middleware/authMiddleware");

const logActivity = require("../services/activity");
const { BUCKET, QUOTA_BYTES, FILE_TYPES } = require("../config");
const MAX_FILE_SIZE = 2 * QUOTA_BYTES; // memory safety limit

const ROLES = {
  OWNER: "owner",
  ADMIN: "admin",
  MEMBER: "member",
  VIEWER: "viewer",
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(authMiddleware);

// ======================================
// HELPERS
// ======================================

function validId(id) {
  return typeof id === "string" && UUID_REGEX.test(id);
}

function safeFileName(name) {
  return name
    .replace(/[\/\\]/g, "_")
    .replace(/[^\w.\- ()]/g, "_")
    .slice(0, 180);
}

async function getMembership(req, res) {
  const organizationId = req.params.organizationId;

  if (!validId(organizationId)) {
    res.status(400).json({ error: "Invalid organization ID" });
    return null;
  }

  if (!req.user?.id) {
    res.status(401).json({ error: "Authentication required" });
    return null;
  }

  const { data, error } = await supabase
    .from("members")
    .select("organization_id, user_id, role")
    .eq("organization_id", organizationId)
    .eq("user_id", req.user.id)
    .maybeSingle();

  if (error) {
    console.error("Membership check error:", error);
    res.status(500).json({
      error: "Unable to verify membership",
    });
    return null;
  }

  if (!data) {
    res.status(403).json({
      error: "You are not a member of this organization",
    });
    return null;
  }

  return data;
}

function hasRole(membership, allowedRoles) {
  return allowedRoles.includes(membership.role);
}

// ======================================
// LIST FILES
// ALL ROLES
// GET /api/organizations/:organizationId/files
// ======================================

router.get("/", async (req, res) => {
  try {
    const membership = await getMembership(req, res);
    if (!membership) return;

    const { folderId } = req.query;

    if (folderId && !validId(folderId)) {
      return res.status(400).json({
        error: "Invalid folder ID",
      });
    }

    let query = supabase
      .from("files")
      .select(
        "id, name, file_size, mime_type, created_at, uploaded_by, folder_id"
      )
      .eq("organization_id", req.params.organizationId)
      .order("created_at", { ascending: false });

    query = folderId
      ? query.eq("folder_id", folderId)
      : query.is("folder_id", null);

    const { data, error } = await query;

    if (error) {
      console.error("List files error:", error);
      return res.status(500).json({
        error: "Unable to load files",
      });
    }

    return res.json(data || []);
  } catch (error) {
    console.error("List files exception:", error);
    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// UPLOAD FILE
// OWNER / ADMIN / MEMBER
// POST /api/organizations/:organizationId/files/upload
// ======================================

router.post("/upload", upload.single("file"), async (req, res) => {
  let storagePath = null;

  try {
    const membership = await getMembership(req, res);
    if (!membership) return;

    if (
      !hasRole(membership, [
        ROLES.OWNER,
        ROLES.ADMIN,
        ROLES.MEMBER,
      ])
    ) {
      return res.status(403).json({
        error: "You do not have permission to upload files",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "Please select a file",
      });
    }

    const organizationId = req.params.organizationId;
    const folderId = req.body.folderId || null;

    if (folderId && !validId(folderId)) {
      return res.status(400).json({
        error: "Invalid folder ID",
      });
    }

    if (folderId) {
      const { data: folder, error: folderError } = await supabase
        .from("folders")
        .select("id")
        .eq("id", folderId)
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (folderError || !folder) {
        return res.status(404).json({
          error: "Folder not found",
        });
      }
    }

    const originalName = safeFileName(req.file.originalname);

    // Check both the extension and the real first bytes of the file
    const type = FILE_TYPES[originalName.split(".").pop().toLowerCase()];
    if (!type || !req.file.buffer.toString("hex", 0, 4).startsWith(type.magic)) {
      return res.status(400).json({ error: "Only valid PDF, PNG, JPG and DOCX files are allowed" });
    }

    storagePath =
      `${organizationId}/${randomUUID()}-${originalName}`;

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, req.file.buffer, {
        contentType: type.mime,
        upsert: false,
      });

    if (uploadError) {
      console.error("Storage upload error:", uploadError);
      return res.status(500).json({
        error: "File upload failed",
      });
    }

    // The database checks the quota and saves the record in one step
    const { data: result, error: dbError } = await supabase.rpc("add_file", {
      p_org: organizationId,
      p_folder: folderId,
      p_name: originalName,
      p_path: storagePath,
      p_size: req.file.size,
      p_type: type.mime,
      p_user: req.user.id,
      p_quota: QUOTA_BYTES,
    });

    if (dbError) {
      console.error("File metadata insert error:", dbError);

      await supabase.storage
        .from(BUCKET)
        .remove([storagePath]);

      return res.status(500).json({
        error: "Could not save file information",
      });
    }

    if (!result.ok) {
      await supabase.storage.from(BUCKET).remove([storagePath]); // undo the upload
      const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2) + " MB";
      return res.status(413).json({
        error: `Quota exceeded. Used ${mb(result.used)}, remaining ${mb(QUOTA_BYTES - result.used)}, file ${mb(req.file.size)}`,
        used: result.used,
        quota: QUOTA_BYTES,
        fileSize: req.file.size,
      });
    }

    await logActivity(organizationId, req.user, "upload", originalName);
    return res.status(201).json({
      message: "File uploaded successfully",
      file: result.file,
    });
  } catch (error) {
    console.error("Upload exception:", error);

    if (storagePath) {
      await supabase.storage
        .from(BUCKET)
        .remove([storagePath]);
    }

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: "File is larger than the whole 15 MB quota",
      });
    }

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// SECURE DOWNLOAD
// ALL ROLES
// GET /api/organizations/:organizationId/files/:fileId/download
// ======================================

router.get("/:fileId/download", async (req, res) => {
  try {
    const membership = await getMembership(req, res);
    if (!membership) return;

    const { organizationId, fileId } = req.params;

    if (!validId(fileId)) {
      return res.status(400).json({
        error: "Invalid file ID",
      });
    }

    const { data: file, error } = await supabase
      .from("files")
      .select("id, name, storage_path")
      .eq("id", fileId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (error) {
      console.error("Download lookup error:", error);
      return res.status(500).json({
        error: "Unable to find file",
      });
    }

    if (!file) {
      return res.status(404).json({
        error: "File not found",
      });
    }

    const { data: signed, error: signedError } =
      await supabase.storage
        .from(BUCKET)
        .createSignedUrl(file.storage_path, 60, {
          download: file.name,
        });

    if (signedError || !signed?.signedUrl) {
      console.error("Signed URL error:", signedError);
      return res.status(500).json({
        error: "Could not generate download link",
      });
    }

    await logActivity(organizationId, req.user, "download", file.name);
    return res.json({
      url: signed.signedUrl,
      expiresIn: 60,
    });
  } catch (error) {
    console.error("Download exception:", error);
    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

// ======================================
// SECURE DELETE
// OWNER / ADMIN: ANY FILE
// MEMBER: OWN FILES ONLY
// VIEWER: NO ACCESS
// DELETE /api/organizations/:organizationId/files/:fileId
// ======================================

router.delete("/:fileId", async (req, res) => {
  try {
    const membership = await getMembership(req, res);
    if (!membership) return;

    const { organizationId, fileId } = req.params;

    if (!validId(fileId)) {
      return res.status(400).json({
        error: "Invalid file ID",
      });
    }

    if (membership.role === ROLES.VIEWER) {
      return res.status(403).json({
        error: "Viewers cannot delete files",
      });
    }

    const { data: file, error: lookupError } = await supabase
      .from("files")
      .select("id, name, storage_path, uploaded_by")
      .eq("id", fileId)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (lookupError) {
      console.error("Delete lookup error:", lookupError);
      return res.status(500).json({
        error: "Unable to find file",
      });
    }

    if (!file) {
      return res.status(404).json({
        error: "File not found",
      });
    }

    // Members can delete only files they uploaded.
    if (
      membership.role === ROLES.MEMBER &&
      file.uploaded_by !== req.user.id
    ) {
      return res.status(403).json({
        error: "Members can only delete their own files",
      });
    }

    // Delete the record first: quota is freed and share links are removed at once
    const { error: dbError } = await supabase
      .from("files")
      .delete()
      .eq("id", fileId)
      .eq("organization_id", organizationId);
    if (dbError) {
      console.error("Database delete error:", dbError);
      return res.status(500).json({ error: "Could not delete file" });
    }

    // Then remove the object from the private bucket
    const { error: storageError } = await supabase.storage
      .from(BUCKET)
      .remove([file.storage_path]);
    if (storageError) console.error("Orphaned object:", file.storage_path, storageError);

    await logActivity(organizationId, req.user, "delete", file.name);
    return res.json({
      message: "File deleted successfully",
    });
  } catch (error) {
    console.error("Delete exception:", error);
    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

module.exports = router;
