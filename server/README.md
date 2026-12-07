# Munim AI server

## Run locally

1. Copy `.env.example` to `.env`, set a private `AUTH_JWT_SECRET`, and install server dependencies with `npm install`.
2. Start MongoDB, then run `npm start`.
3. Install and start [Ollama](https://ollama.com/) and pull the model configured in `OLLAMA_MODEL` (the example uses `ollama pull qwen2.5:3b`). Text commands need Ollama.
4. Sign in to the dashboard, add the approved sender's full phone number including country code, save it, and select **Connect WhatsApp**.
5. In WhatsApp on the linked phone, open **Linked devices → Link a device** and scan the QR code shown in the dashboard. Keep the server running.

The WhatsApp session is stored locally in `server/.wwebjs_auth/` and is ignored by Git. Only direct messages from numbers in the owner's allowlist are processed; group and unapproved messages are ignored. Commands pass through the local parser and deterministic ledger checks before any append-only ledger entry is created. Confirmation replies such as `haan` and `nahi` are handled in WhatsApp.

WhatsApp text processing uses Ollama. For voice notes, also install `ffmpeg`, install the packages in `stt-service/requirements.txt`, set `WHISPER_MODEL=small`, configure `STT_URL=http://localhost:8000/transcribe`, and run `uvicorn main:app --app-dir stt-service --host 127.0.0.1 --port 8000` from the repository root. Voice notes are limited to 60 seconds by the audio pipeline and 15 MB at download.

This uses WhatsApp Web automation via `whatsapp-web.js`, not Meta's official WhatsApp Business Cloud API. QR pairing is required and WhatsApp may disconnect or require re-linking.
