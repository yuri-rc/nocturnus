import fs from "fs";
import path from "path";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { config } from "../../config/index.js";
import { LocalStorageAdapter } from "./localStorage.js";

const execFileAsync = promisify(execFile);

function getRcloneConfigArgs(): string[] {
  const possiblePaths = [
    "/root/.config/rclone/rclone.conf",
    path.resolve(process.cwd(), "rclone/rclone.conf"),
    path.resolve(process.cwd(), "backend/rclone/rclone.conf"),
    path.resolve(process.cwd(), "../rclone/rclone.conf"),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      return ["--config", p];
    }
  }
  return [];
}

export class RcloneStorageAdapter extends LocalStorageAdapter {
  override readonly name = "RcloneStorageAdapter";
  private mountProcess: ChildProcess | null = null;

  init(): void {
    if (!config.rcloneRemote) return;
    if (!fs.existsSync(config.musicLibraryPath)) {
      try {
        fs.mkdirSync(config.musicLibraryPath, { recursive: true });
      } catch (e: any) {
        console.warn(
          `[rclone] Aviso: Não foi possível criar ${config.musicLibraryPath}: ${e.message}`,
        );
      }
    }
    console.log(
      `[rclone] Iniciando mount de ${config.rcloneRemote} em ${config.musicLibraryPath}...`,
    );
    const args = [
      "mount",
      config.rcloneRemote,
      config.musicLibraryPath,
      "--read-only",
      "--allow-other",
      "--dir-cache-time",
      "9999h",
      "--poll-interval",
      "15s",
      "--buffer-size",
      "16M",
      "--vfs-read-chunk-size",
      "1M",
      "--vfs-read-chunk-size-limit",
      "32M",
      "--vfs-cache-mode",
      "off",
    ];
    try {
      this.mountProcess = spawn("rclone", args, {
        stdio: ["ignore", "pipe", "pipe"],
      });
      this.mountProcess.stdout?.on("data", (d: Buffer) =>
        console.log(`[rclone] ${d.toString().trim()}`),
      );
      this.mountProcess.stderr?.on("data", (d: Buffer) =>
        console.error(`[rclone] ${d.toString().trim()}`),
      );
      this.mountProcess.on("error", (err: any) =>
        console.error(`[rclone] Erro no processo de mount:`, err.message),
      );
      this.mountProcess.on("close", (code: number | null) =>
        console.log(`[rclone] Mount encerrado (código ${code})`),
      );
    } catch (e: any) {
      console.error(`[rclone] Falha ao disparar rclone mount:`, e.message);
    }
  }

  shutdown(): void {
    if (this.mountProcess) {
      console.log("[rclone] Encerrando mount...");
      try {
        this.mountProcess.kill("SIGTERM");
      } catch {}
      this.mountProcess = null;
    }
  }

  override async saveTrack(
    destinationRelPath: string,
    localSourcePath: string,
  ): Promise<void> {
    const relDir = path.dirname(destinationRelPath);
    const remoteDest = `${config.rcloneRemote}${relDir}/`;
    console.log(`[storage] Enviando via rclone copy para ${remoteDest}...`);
    await execFileAsync(
      "rclone",
      ["copy", localSourcePath, remoteDest, ...getRcloneConfigArgs()],
      { timeout: 180000 },
    );
    console.log(`[storage] rclone copy concluído com sucesso: ${remoteDest}`);
  }

  override async deleteTrack(filePath: string): Promise<void> {
    const relPath = path.isAbsolute(filePath)
      ? path.relative(config.musicLibraryPath, filePath)
      : filePath;
    const remoteTarget = `${config.rcloneRemote}${relPath}`;
    try {
      await execFileAsync(
        "rclone",
        ["deletefile", remoteTarget, ...getRcloneConfigArgs()],
        { timeout: 60000 },
      );
    } catch (e: any) {
      console.warn(`[storage] Falha ao deletar arquivo no remote:`, e.message);
    }
  }

  override async deleteAlbumFolder(albumRelPath: string): Promise<void> {
    const relPath = path.isAbsolute(albumRelPath)
      ? path.relative(config.musicLibraryPath, albumRelPath)
      : albumRelPath;
    const remoteTarget = `${config.rcloneRemote}${relPath}/`;
    try {
      await execFileAsync(
        "rclone",
        ["purge", remoteTarget, ...getRcloneConfigArgs()],
        { timeout: 60000 },
      );
    } catch (e: any) {
      console.warn(`[storage] Falha ao deletar pasta no remote:`, e.message);
    }
  }

  async copyToLocal(
    sourcePath: string,
    destPath: string,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!sourcePath.startsWith(config.musicLibraryPath)) {
      throw new Error("Source path outside mounted library");
    }
    const relPath = path.relative(config.musicLibraryPath, sourcePath);
    const remotePrefix = config.rcloneRemote.endsWith(":")
      ? config.rcloneRemote
      : `${config.rcloneRemote}:`;
    const remotePath = `${remotePrefix}${relPath.replace(/\\/g, "/")}`;

    await new Promise<void>((resolve, reject) => {
      const proc = spawn("rclone", ["copyto", remotePath, destPath], {
        signal,
        stdio: "ignore",
        killSignal: "SIGKILL",
      });
      proc.on("error", (err) => reject(err));
      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`rclone copyto failed with code ${code}`));
      });
    });
  }
}
