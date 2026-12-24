import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createError } from 'h3';
import {appendFileSync,existsSync,mkdirSync,readFileSync,renameSync,writeFileSync,statSync} from "node:fs";
import { dirname,join } from "node:path";
import { getAppConfig } from "../utils/runtime-config";
import { writeLog } from "../utils/logger";
import { ocrProcessManager } from "./ocr-process.service";
import { getOcrInstallSettings } from "./ocr-install-settings.service";

type InstallerState = "idle" | "installing" | "succeeded" | "failed";

type InstallerStatus = {
  state: InstallerState;
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  errorMessage: string | null;
  logTail: string[];
  stage?: string;
  logPath?: string;
  installSupported?: boolean;
  setupScript: string;
  venvDir: string;
};

const maxLogLines = 80;

function getVenvDir(pythonBin: string) {
  return dirname(dirname(pythonBin));
}

export class OcrRuntimeInstaller {
  private loadedPath="";
  private heartbeat:ReturnType<typeof setInterval>|null=null;
  private paths(){const root=join(getAppConfig().logDir,"ocr-install");return {root,status:join(root,"status.json"),log:join(root,"install.log")};}
  private persist(){try{const p=this.paths();mkdirSync(p.root,{recursive:true});writeFileSync(p.status+".tmp",JSON.stringify(this.status),{mode:0o600});renameSync(p.status+".tmp",p.status);}catch(error){void writeLog("warn","OCR install status could not be saved",{error:String(error)});}}
  private append(text:string){
    const p=this.paths();
    const clean=text.replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/g,"$1[redacted]@");
    try{mkdirSync(p.root,{recursive:true});if(existsSync(p.log)&&statSync(p.log).size>2*1024*1024)renameSync(p.log,p.log+".previous");
    appendFileSync(p.log,clean,{mode:0o600});}catch(error){void writeLog("warn","OCR install log could not be saved",{error:String(error)});}
    for(const line of clean.split(/\r?\n/)){if(line.trim())this.status.logTail.push(line.slice(0,1000));if(line.startsWith("== "))this.status.stage=line.replace(/^== | ==$/g,"");}
    this.status.logTail=this.status.logTail.slice(-maxLogLines);
  }
  private load(){const p=this.paths();if(this.loadedPath===p.status)return;this.loadedPath=p.status;
    try{const saved=JSON.parse(readFileSync(p.status,"utf8"));if(["idle","installing","succeeded","failed"].includes(saved.state)){this.status={...this.status,...saved,logTail:[]};if(existsSync(p.log))this.status.logTail=readFileSync(p.log,"utf8").split(/\r?\n/).filter(Boolean).slice(-maxLogLines);if(saved.state==="installing"){this.status.state="failed";this.status.finishedAt=new Date().toISOString();this.status.errorMessage="上次安装被应用重启中断，请先刷新环境状态，再重试安装。";this.append(this.status.errorMessage+"\n");this.persist();}}}catch{}
  }
  readLog(){this.load();const p=this.paths();return existsSync(p.log)?readFileSync(p.log,"utf8"):"暂无安装日志，请先安装 OCR 环境。";}

  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<InstallerStatus> | null = null;
  private status: Omit<InstallerStatus, "running" | "setupScript" | "venvDir"> = {
    state: "idle",
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    errorMessage: null,
    logTail: []
  };

  getStatus(): InstallerStatus {
    this.load();
    const config = getAppConfig();
    return {
      ...this.status,
      logPath:this.paths().log,
      installSupported:process.env.APP_DEPLOYMENT!=="docker",
      running: Boolean(this.starting || (this.child && !this.child.killed)),
      setupScript: config.ocrSetupScript,
      venvDir: getVenvDir(config.ocrPythonBin)
    };
  }

  async start() {
    this.load();
    if (!this.starting) {
      const startedAt = new Date().toISOString();
      this.starting = this.beginInstall().catch(error => {
        this.status = {...this.status,state:"failed",startedAt,finishedAt:new Date().toISOString(),
          errorMessage:error instanceof Error?error.message:"OCR 安装检查失败"};
        this.append(this.status.errorMessage+"\n");this.persist();
        throw error;
      }).finally(() => {
        this.starting = null;
      });
    }
    await this.starting;
    return this.getStatus();
  }

  private async beginInstall() {
    if (this.child && !this.child.killed) {
      return this.getStatus();
    }

    const runtime = await ocrProcessManager.checkRuntime(true);
    if (runtime.ready) {
      this.status = {
        state: "succeeded",
        startedAt: this.status.startedAt,
        finishedAt: new Date().toISOString(),
        exitCode: 0,
        errorMessage: null,
        logTail: ["OCR 运行环境已就绪，无需重复安装。"]
      };
      this.append("OCR 运行环境已就绪，无需重复安装。\n");this.persist();
      return this.getStatus();
    }

    const config = getAppConfig();
    if (process.env.APP_DEPLOYMENT==='docker') throw createError({statusCode:409,statusMessage:'Docker OCR 环境随镜像提供，请检查容器日志或重建镜像'});
    this.status = {
      state: "installing",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      errorMessage: null,
      logTail: []
    };

    const child = spawn("/bin/sh", [config.ocrSetupScript], {
      env: {
        ...process.env,
        STORAGE_DIR: config.storageDir,
        OCR_VENV_DIR: getVenvDir(config.ocrPythonBin),
        PIP_INDEX_URL: getOcrInstallSettings().resolvedPipIndexUrl,
        PYTHON_BIN: process.env.PYTHON_BIN || "",
        PYTHONUNBUFFERED:"1"
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    this.child = child;

    const append = (chunk: Buffer | string) => this.append(String(chunk));
    this.append(`${this.status.startedAt} 开始安装 OCR 环境\n`);this.persist();
    this.heartbeat=setInterval(()=>{this.append(`${new Date().toISOString()} 安装仍在进行，下载较大依赖可能需要几分钟，请勿重复安装。\n`);},30000);this.heartbeat.unref();
    child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => {
      this.status = {
        ...this.status,
        state: "failed",
        finishedAt: new Date().toISOString(),
        errorMessage: error.message
      };
      this.append(error.message+"\n");this.persist();
      void writeLog("error", "OCR runtime installer failed to start", { error: error.message });
    });
    child.on("close", async (code,signal) => {
      if(this.heartbeat){clearInterval(this.heartbeat);this.heartbeat=null;}
      let ready=false;
      if(code===0){this.status.stage="验证运行环境";try{ready=Boolean((await ocrProcessManager.checkRuntime(true)).ready);}catch(error){this.append(String(error)+"\n");}}
      const ok=code===0&&ready;
      this.status={...this.status,state:ok?"succeeded":"failed",finishedAt:new Date().toISOString(),exitCode:code,
        errorMessage:ok?null:code===0?"安装脚本已完成，但运行环境验证失败，请查看安装日志。":`OCR 运行环境安装失败，退出码 ${code??"unknown"}${signal?`，信号 ${signal}`:""}`};
      this.append((this.status.errorMessage||"OCR 运行环境安装成功并通过验证")+"\n");this.persist();this.child=null;
      void writeLog(ok?"info":"error","OCR runtime installer finished",{exitCode:code,state:this.status.state});
    });

    return this.getStatus();
  }
}

export const ocrRuntimeInstaller = new OcrRuntimeInstaller();
