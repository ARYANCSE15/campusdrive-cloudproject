
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const supabase = require("./supabase");
const createAuthClient = require("./auth");
const organizationRoutes = require("./routes/organizationRoutes");

const app = express();

// ======================================
// MIDDLEWARE
// ======================================
app.use(cors());
app.use(express.json());

// ======================================
// HOME ROUTE
// ======================================
app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Welcome to CampusDrive API",
        project: "CampusDrive",
        status: "running"
    });
});

// ======================================
// HEALTH CHECK
// ======================================
app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "healthy",
        project: "CampusDrive",
        environment: process.env.NODE_ENV || "development"
    });
});

// ======================================
// DATABASE CONNECTION TEST
// ======================================
app.get("/test-db", async (req, res) => {
    try {
        const { data, error } = await supabase
            .from("test_connection")
            .select("*")
            .limit(1);

        if (error) {
            console.error("Database test error:", error);

            return res.status(500).json({
                success: false,
                message: "Database connection test failed."
            });
        }

        res.status(200).json({
            success: true,
            message: "Supabase connection successful!",
            data
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Database connection failed."
        });
    }
});

// ======================================
// USER REGISTRATION
// ======================================
app.post("/api/auth/register", async (req, res) => {
    try {
        const { fullName, email, password } = req.body;

        if (
            !fullName?.trim() ||
            !email?.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Full name, email and password are required."
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters."
            });
        }

        const authClient = createAuthClient();

        const { data, error } = await authClient.auth.signUp({
            email: email.trim(),
            password,
            options: {
                data: {
                    full_name: fullName.trim()
                }
            }
        });

        if (error) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        res.status(201).json({
            success: true,
            message: data.session
                ? "Registration successful!"
                : "Account created. Please verify your email.",
            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error("Registration error:", error);

        res.status(500).json({
            success: false,
            message: "Registration failed."
        });
    }
});

// ======================================
// USER LOGIN
// ======================================
app.post("/api/auth/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        const authClient = createAuthClient();

        const { data, error } =
            await authClient.auth.signInWithPassword({
                email,
                password
            });

        if (error) {
            return res.status(401).json({
                success: false,
                message: error.message
            });
        }

        res.status(200).json({
            success: true,
            message: "Login successful!",
            user: data.user,
            session: data.session
        });

    } catch (error) {
        console.error("Login error:", error);

        res.status(500).json({
            success: false,
            message: "Login failed."
        });
    }
});

// ======================================
// ORGANIZATION ROUTES
// ======================================
app.use("/api/organizations", organizationRoutes);

// ======================================
// 404 HANDLER
// ======================================
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found."
    });
});

// ======================================
// GLOBAL ERROR HANDLER
// ======================================
app.use((err, req, res, next) => {
    console.error("Server error:", err);

    res.status(500).json({
        success: false,
        message: "Internal server error."
    });
});

// ======================================
// START SERVER
// ======================================
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`CampusDrive server running on port ${PORT}`);
});
