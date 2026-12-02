import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { getHighlightColours, updateHighlightColours } from "../controllers/highlightController.js";

const router = express.Router();

router.get("/", authenticateToken, getHighlightColours);
router.put("/", authenticateToken, updateHighlightColours);

export default router;
