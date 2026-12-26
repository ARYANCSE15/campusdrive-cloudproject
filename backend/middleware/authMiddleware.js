
const createAuthClient = require("../auth");

const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Authentication token is required."
            });
        }

        const token = authHeader.split(" ")[1];

        const authClient = createAuthClient();

        const { data, error } = await authClient.auth.getUser(token);

        if (error || !data.user) {
            return res.status(401).json({
                message: "Invalid or expired authentication token."
            });
        }

        req.user = data.user;
        next();

    } catch (error) {
        res.status(500).json({
            message: "Authentication failed.",
            error: error.message
        });
    }
};

module.exports = authMiddleware;
