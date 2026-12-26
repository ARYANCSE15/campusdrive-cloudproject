
const express = require("express");
const router = express.Router();

const supabase = require("../supabase");
const authMiddleware = require("../middleware/authMiddleware");

// ======================================
// CREATE ORGANIZATION
// POST /api/organizations
// ======================================
router.post("/", authMiddleware, async (req, res) => {
    try {
        const { name } = req.body;

        if (!name || typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "A valid organization name is required."
            });
        }

        // Create organization
        const { data: organization, error: orgError } = await supabase
            .from("organizations")
            .insert({
                name: name.trim()
            })
            .select()
            .single();

        if (orgError) {
            console.error("Organization creation error:", orgError);

            return res.status(500).json({
                success: false,
                message: "Could not create organization."
            });
        }

        // Add creator as organization owner
        const { error: memberError } = await supabase
            .from("members")
            .insert({
                organization_id: organization.id,
                user_id: req.user.id,
                role: "owner"
            });

        // Roll back organization if membership creation fails
        if (memberError) {
            await supabase
                .from("organizations")
                .delete()
                .eq("id", organization.id);

            console.error("Owner membership error:", memberError);

            return res.status(500).json({
                success: false,
                message: "Could not assign organization owner."
            });
        }

        return res.status(201).json({
            success: true,
            message: "Organization created successfully!",
            organization: {
                id: organization.id,
                name: organization.name,
                created_at: organization.created_at
            },
            role: "owner"
        });

    } catch (error) {
        console.error("Create organization error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
});

// ======================================
// GET MY ORGANIZATIONS
// GET /api/organizations
// ======================================
router.get("/", authMiddleware, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("members")
            .select(`
                role,
                organizations (
                    id,
                    name,
                    created_at
                )
            `)
            .eq("user_id", req.user.id);

        if (error) {
            console.error("Organization fetch error:", error);

            return res.status(500).json({
                success: false,
                message: "Could not fetch organizations."
            });
        }

        return res.status(200).json({
            success: true,
            organizations: data
        });

    } catch (error) {
        console.error("Get organizations error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error."
        });
    }
});

module.exports = router;
