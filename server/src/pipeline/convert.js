import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import ffmpeg from "fluent-ffmpeg";

const MAX_DURATION_SECONDS = 60;
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STT_VENV_PYTHON = path.join(SERVER_ROOT, "stt-service", ".venv", "Scripts", "python.exe");

function runPythonConversion(inputPath, wavPath) {
  return new Promise((resolve, reject) => {
    const pythonPath = process.env.STT_VENV_PYTHON || STT_VENV_PYTHON;
    const script = [
      "import av, sys",
      "src,dst=sys.argv[1:3]",
      "container=av.open(src)",
      "duration=float(container.duration or 0)/1000000",
      "if duration<=0 or duration>60: raise RuntimeError('INVALID_DURATION')",
      "stream=next(s for s in container.streams if s.type=='audio')",
      "out=av.open(dst,'w')",
      "ostream=out.add_stream('pcm_s16le',rate=16000)",
      "ostream.layout='mono'",
      "for frame in container.decode(stream):",
      " frame.pts=None",
      " frame=frame.reformat(sample_rate=16000,layout='mono',format='s16')",
      " for packet in ostream.encode(frame): out.mux(packet)",
      "for packet in ostream.encode(): out.mux(packet)",
      "out.close()",
      "container.close()",
    ].join("\n");
    const child = spawn(pythonPath, ["-c", script, inputPath, wavPath], { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => reject(pipelineError("Python audio converter is unavailable", "AUDIO_CONVERSION_FAILED", error)));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(pipelineError("Unable to convert audio to WAV", "AUDIO_CONVERSION_FAILED", new Error(stderr || `Python exited ${code}`)));
    });
  });
}

function pipelineError(message, code, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  return error;
}

function probeDuration(inputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(inputPath, (error, metadata) => {
      if (error) {
        const pythonPath = process.env.STT_VENV_PYTHON || STT_VENV_PYTHON;
        const script = "import av,sys\ncontainer=av.open(sys.argv[1])\nprint(float(container.duration or 0)/1000000)\ncontainer.close()";
        const child = spawn(pythonPath, ["-c", script, inputPath], { windowsHide: true });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
        child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
        child.on("error", (fallbackError) => reject(pipelineError("Unable to read audio metadata", "AUDIO_CONVERSION_FAILED", fallbackError)));
        child.on("close", (code) => {
          if (code !== 0) {
            reject(pipelineError("Unable to read audio metadata", "AUDIO_CONVERSION_FAILED", new Error(stderr || `Python exited ${code}`)));
            return;
          }
          const duration = Number(stdout.trim());
          if (!Number.isFinite(duration) || duration <= 0) {
            reject(pipelineError("Audio duration is missing or invalid", "AUDIO_INVALID"));
            return;
          }
          if (duration > MAX_DURATION_SECONDS) {
            reject(pipelineError("Audio must be 60 seconds or shorter", "AUDIO_TOO_LONG"));
            return;
          }
          resolve(duration);
        });
        return;
      }

      const duration = Number(metadata.format && metadata.format.duration);
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(pipelineError("Audio duration is missing or invalid", "AUDIO_INVALID"));
        return;
      }
      if (duration > MAX_DURATION_SECONDS) {
        reject(pipelineError("Audio must be 60 seconds or shorter", "AUDIO_TOO_LONG"));
        return;
      }

      resolve(duration);
    });
  });
}

function isEntirelySilent(stderrLines, duration) {
  const events = [];
  const expression = /silence_(start|end):\s*(-?\d+(?:\.\d+)?)/g;

  for (const line of stderrLines) {
    for (const match of line.matchAll(expression)) {
      events.push({ type: match[1], time: Number(match[2]) });
    }
  }

  let silenceStart = null;
  let silentDuration = 0;
  for (const event of events) {
    if (event.type === "start") {
      silenceStart = event.time;
    } else if (silenceStart !== null) {
      silentDuration += Math.max(0, event.time - silenceStart);
      silenceStart = null;
    }
  }
  if (silenceStart !== null) {
    silentDuration += Math.max(0, duration - silenceStart);
  }

  return silentDuration / duration >= 0.99;
}

export async function convertToWav(inputPath) {
  if (typeof inputPath !== "string" || inputPath.trim() === "") {
    throw pipelineError("An audio file path is required", "AUDIO_INVALID");
  }

  await fs.access(inputPath).catch((error) => {
    throw pipelineError("Audio file is unavailable", "AUDIO_INVALID", error);
  });
  const duration = await probeDuration(inputPath);
  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "khata-stt-"));
  const wavPath = path.join(tempDirectory, "audio.wav");

  try {
    let stderrLines = [];
    let fallbackUsed = false;
    try {
      stderrLines = await new Promise((resolve, reject) => {
        const lines = [];
        ffmpeg(inputPath)
          .noVideo()
          .audioChannels(1)
          .audioFrequency(16000)
          .audioFilters("silencedetect=noise=-50dB:d=0.25")
          .format("wav")
          .on("stderr", (line) => lines.push(line))
          .on("error", (error) => reject(error))
          .on("end", () => resolve(lines))
          .save(wavPath);
      });
    } catch {
      fallbackUsed = true;
      await runPythonConversion(inputPath, wavPath);
    }

    if (!fallbackUsed && isEntirelySilent(stderrLines, duration)) {
      throw pipelineError("Audio contains only silence", "AUDIO_SILENT");
    }

    return {
      wavPath,
      duration,
      cleanup: () => fs.rm(tempDirectory, { recursive: true, force: true })
    };
  } catch (error) {
    await fs.rm(tempDirectory, { recursive: true, force: true });
    throw error;
  }
}
