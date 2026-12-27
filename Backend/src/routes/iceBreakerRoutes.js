import express from "express";
import {   getIceBreakers, 
  saveIceBreakers, 
  deleteIceBreakers, 
  pushIceBreakersToMeta} from "../controllers/iceBreakerController.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const iceBreakerRoutes = express.Router();

// Middleware: Ensure user is logged in
// router.use(requireAuth); 

// Routes
iceBreakerRoutes.get("/", requireAuth, getIceBreakers);
iceBreakerRoutes.post("/", requireAuth, saveIceBreakers);
iceBreakerRoutes.post("/sync", requireAuth, pushIceBreakersToMeta);
iceBreakerRoutes.delete("/",requireAuth, deleteIceBreakers);

export default iceBreakerRoutes;