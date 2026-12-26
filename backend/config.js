// All system parameters in one place (from the problem statement)
module.exports = {
  BUCKET: "campusdrive-files",
  QUOTA_BYTES: 15 * 1024 * 1024, // 15 MB per workspace
  SHARE_EXPIRY_MINUTES: 10,
  // Allowed extensions, their content type and the first bytes of a real file
  FILE_TYPES: {
    pdf: { mime: "application/pdf", magic: "25504446" },
    png: { mime: "image/png", magic: "89504e47" },
    jpg: { mime: "image/jpeg", magic: "ffd8ff" },
    jpeg: { mime: "image/jpeg", magic: "ffd8ff" },
    docx: {
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      magic: "504b0304",
    },
  },
};
