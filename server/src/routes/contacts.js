import { Router } from "express";
import { authOwner } from "../middleware/authOwner.js";
import { listContacts, createContact, updateContact } from "../controllers/contacts.js";

const router = Router();
router.use(authOwner);
router.get("/", listContacts);
router.post("/", createContact);
router.patch("/:id", updateContact);

export default router;
