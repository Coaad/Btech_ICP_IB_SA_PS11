# STT service

Install dependencies and configure a faster-whisper model:

```powershell
python -m pip install -r requirements.txt
$env:WHISPER_MODEL = "small"
uvicorn main:app --app-dir stt-service --host 0.0.0.0 --port 8000
```

The service accepts WAV uploads at `POST /transcribe`, uses Hindi as the
language hint, and returns the transcript, clamped confidence, and inference
time. `WHISPER_DEVICE` and `WHISPER_COMPUTE_TYPE` are optional; they default to
`cpu` and `int8`. Requests return `STT_UNAVAILABLE` if the model is missing or
cannot be initialized. The Node server also needs `ffmpeg` and `ffprobe`
available on `PATH` to convert incoming OGG audio.
