import { Router } from "express";
import { authOwner } from "../middleware/authOwner.js";
import * as controller from "../controllers/ledger.controller.js";

const router = Router();
router.use(authOwner);
router.route("/contacts/:id/entries")
  .get(controller.asyncRoute(controller.listEntries))
  .post(controller.asyncRoute(controller.addManualEntry));
router.post("/entries/:id/undo", controller.asyncRoute(controller.undo));
router.get("/voice-notes", controller.asyncRoute(controller.listVoiceNotes));
router.get("/pending", controller.asyncRoute(controller.listPending));
router.post("/pending/:id/confirm", controller.asyncRoute(controller.confirmPending));
router.post("/pending/:id/cancel", controller.asyncRoute(controller.cancelPending));
router.get("/voice-notes/:id", controller.asyncRoute(controller.getVoiceNote));
router.get("/voice-notes/:id/audio", controller.asyncRoute(controller.streamVoiceAudio));
router.post("/voice-notes/:id/rerun", controller.asyncRoute(controller.rerunVoiceNote));
router.get("/settings", controller.asyncRoute(controller.getSettings));
router.put("/settings", controller.asyncRoute(controller.updateSettings));
router.get("/reports/aging", controller.asyncRoute(controller.agingReport));
router.get("/reports/monthly", controller.asyncRoute(controller.monthlyReport));
router.get("/export.csv", controller.asyncRoute(controller.exportCsv));
router.post("/reminders/preview", controller.asyncRoute(controller.previewReminder));
router.post("/reminders/send", controller.asyncRoute(controller.sendReminder));

export default router;
