import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { getAppConfig } from "../utils/runtime-config";
import { writeLog } from "../utils/logger";

export type OcrWorkerResult = {
  id: string;
  ok: boolean;
  engine?: string;
  modelVersion?: string;
  lines?: Array<{
    id: string;
    text: string;
    confidence: number;
    box?: number[][];
  }>;
  elapsedMs?: number;
  engineElapsed?: unknown;
  errorCode?: string;
  errorMessage?: string;
};

type RuntimeState = {
  state: "unchecked" | "checking" | "ready" | "unavailable" | "stopped";
  ready: boolean;
  checkedAt: string | null;
  engine: string | null;
  modelVersion: string | null;
  rapidocrVersion: string | null;
  openvinoVersion: string | null;
  runtimeVersion: string | null;
  pythonVersion: string | null;
  errorCode: string | null;
  errorMessage: string | null;
};

type PendingRequest = {
  id: string;
  resolve: (result: OcrWorkerResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const initialState: RuntimeState = {
  state: "unchecked",
  ready: false,
  checkedAt: null,
  engine: null,
  modelVersion: null,
  rapidocrVersion: null,
  openvinoVersion: null,
  runtimeVersion: null,
  pythonVersion: null,
  errorCode: null,
  errorMessage: null
};

class OcrProcessManager {
  private state: RuntimeState = { ...initialState };
  private child: ChildProcessWithoutNullStreams | null = null;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private pending?: PendingRequest;
  private queue = Promise.resolve();
  private generation = 0;
  private checkPromise: Promise<RuntimeState> | null = null;

  getStatus() {
    return {
      ...this.state,
      running: Boolean(this.child && !this.child.killed),
      pythonBin: getAppConfig().ocrPythonBin,
      workerScript: getAppConfig().ocrWorkerScript
    };
  }

  async checkRuntime(force = false) {
    if (!force && this.child && !this.child.killed && this.state.ready) return this.getStatus();
    const checkedAt = this.state.checkedAt ? Date.parse(this.state.checkedAt) : 0;
    if (!force && checkedAt && Date.now() - checkedAt < 60_000) {
      return this.getStatus();
    }
    if (this.checkPromise) {
      return this.checkPromise;
    }

    this.state = { ...this.state, state: "checking", ready: false };
    this.checkPromise = this.runCheck().finally(() => {
      this.checkPromise = null;
    });
    return this.checkPromise;
  }

  private runCheck() {
    const config = getAppConfig();
    return new Promise<RuntimeState>((resolve) => {
      const child = spawn(config.ocrPythonBin, [config.ocrWorkerScript, "--check"], {
        stdio: ["ignore", "pipe", "pipe"]
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (payload?: Record<string, unknown>, fallbackMessage?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const ready = payload?.ok === true;
        this.state = {
          state: ready ? "ready" : "unavailable",
          ready,
          checkedAt: new Date().toISOString(),
          engine: typeof payload?.engine === "string" ? payload.engine : null,
          modelVersion: typeof payload?.modelVersion === "string" ? payload.modelVersion : null,
          rapidocrVersion: typeof payload?.rapidocrVersion === "string" ? payload.rapidocrVersion : null,
          openvinoVersion: typeof payload?.openvinoVersion === "string" ? payload.openvinoVersion : null,
          runtimeVersion: typeof payload?.runtimeVersion === "string" ? payload.runtimeVersion : null,
          pythonVersion: typeof payload?.pythonVersion === "string" ? payload.pythonVersion : null,
          errorCode:
            ready
              ? null
              : typeof payload?.errorCode === "string"
                ? payload.errorCode
                : "OCR_RUNTIME_UNAVAILABLE",
          errorMessage:
            ready
              ? null
              : typeof payload?.errorMessage === "string"
                ? payload.errorMessage
                : fallbackMessage || stderr.trim() || "OCR 运行环境不可用"
        };
        resolve(this.state);
      };
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        finish(undefined, "OCR 运行环境检查超时");
      }, 15_000);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("error", (error) => finish(undefined, error.message));
      child.on("close", () => {
        try {
          const lastLine = stdout.trim().split("\n").at(-1);
          finish(lastLine ? JSON.parse(lastLine) : undefined);
        } catch (error) {
          finish(undefined, error instanceof Error ? error.message : "OCR 环境检查结果无效");
        }
      });
    });
  }

  private async start(generation: number) {
    const runtime = await this.checkRuntime();
    if (generation !== this.generation) throw new Error("OCR Worker 已停止");
    if (!runtime.ready) {
      throw new Error(runtime.errorMessage || "OCR 运行环境不可用");
    }

    const config = getAppConfig();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(config.ocrPythonBin, [config.ocrWorkerScript], {
        stdio: ["pipe", "pipe", "pipe"]
      });
      this.child = child;
      let ready = false;
      const readyTimer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error("OCR Worker 启动超时"));
      }, 30_000);
      const reader = createInterface({ input: child.stdout });

      reader.on("line", (line) => {
        if (child !== this.child) return;
        let message: OcrWorkerResult & { type?: string };
        try {
          message = JSON.parse(line);
        } catch {
          void writeLog("warn", "Ignored invalid OCR worker output", { line });
          return;
        }

        if (message.type === "ready") {
          clearTimeout(readyTimer);
          if (!message.ok) {
            child.kill("SIGTERM");
            reject(new Error(message.errorMessage || "OCR Worker 启动失败"));
            return;
          }
          ready = true;
          this.state = {
            ...this.state,
            state: "ready",
            ready: true,
            engine: message.engine || this.state.engine,
            modelVersion: message.modelVersion || this.state.modelVersion,
            errorCode: null,
            errorMessage: null
          };
          resolve();
          return;
        }

        const pending = this.pending;
        if (!pending || pending.id !== message.id) return;
        clearTimeout(pending.timer);
        this.pending = undefined;
        pending.resolve(message);
      });

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => {
        void writeLog("warn", "OCR worker stderr", { output: String(chunk).slice(-4000) });
      });
      const onError = (error: Error) => {
        clearTimeout(readyTimer);
        if (!ready) reject(error);
        if (child !== this.child) return;
        child.kill("SIGTERM");
        this.handleExit(error);
      };
      child.on("error", onError);
      child.stdin.on("error", onError);
      child.on("close", (code) => {
        clearTimeout(readyTimer);
        if (!ready) reject(new Error(`OCR Worker 启动失败，退出码 ${code ?? "unknown"}`));
        if (child === this.child) this.handleExit(new Error(`OCR Worker 已退出，退出码 ${code ?? "unknown"}`));
      });
    });
  }

  private handleExit(error: Error) {
    clearTimeout(this.idleTimer);
    this.child = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(error);
      this.pending = undefined;
    }
    this.state = {
      ...this.state,
      checkedAt: null,
      state: "stopped",
      ready: false,
      errorCode: "OCR_WORKER_STOPPED",
      errorMessage: error.message
    };
  }

  recognize(id: string, imagePath: string, imageRole?: string) {
    // Python processes stdin sequentially. Start each timeout only when dispatched.
    const generation = this.generation;
    const result = this.queue.then(async () => {
      if (generation !== this.generation) throw new Error("OCR Worker 已停止");
      clearTimeout(this.idleTimer);
      if (!this.child || this.child.killed) await this.start(generation);
      const child = this.child;
      if (!child || child.killed) throw new Error("OCR Worker 未运行");

      return new Promise<OcrWorkerResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          this.child = null;
          this.pending = undefined;
          reject(new Error("OCR 识别超时"));
        }, 180_000);
        this.pending = { id, resolve, reject, timer };
        child.stdin.write(`${JSON.stringify({ id, imagePath, imageRole })}\n`);
      }).finally(() => {
        if (!this.child) return;
        this.idleTimer = setTimeout(() => this.stop(), 60_000);
        this.idleTimer.unref();
      });
    });
    this.queue = result.then(() => {}, () => {});
    return result;
  }

  stop() {
    this.generation++;
    clearTimeout(this.idleTimer);
    this.child?.kill("SIGTERM");
    // Idle shutdown leaves the runtime available for the next request.
    if (this.pending) this.handleExit(new Error("OCR Worker 已停止"));
    else this.child = null;
  }
}

export const ocrProcessManager = new OcrProcessManager();
