import fs from "fs";
import { execFile } from "child_process";
import { promisify } from "util";
import { downloadCpuLimiter } from "./asyncLimiter.js";

const execFileAsync = promisify(execFile);

/**
 * Normaliza valores brutos de número de disco (números, strings "2/3", "02", tags de áudio)
 * para um inteiro positivo >= 1. Valores inválidos retornam 1.
 */
export function parseDiscNumber(raw: unknown): number {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return 1;
    const floored = Math.floor(raw);
    return floored >= 1 ? floored : 1;
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return 1;
    const beforeSlash = trimmed.split("/")[0]?.trim() ?? "";
    if (!/^\d+$/.test(beforeSlash)) return 1;
    const parsed = parseInt(beforeSlash, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  }

  return 1;
}

export interface DiscTrackSortable {
  disc_number?: number | null;
  track_number?: number | null;
  title?: string | null;
}

/**
 * Comparador canônico multi-disco: disc_number ASC, track_number ASC, title ASC.
 */
export function compareMultiDiscTracks(
  a: DiscTrackSortable,
  b: DiscTrackSortable,
): number {
  const discDiff = parseDiscNumber(a.disc_number) - parseDiscNumber(b.disc_number);
  if (discDiff !== 0) return discDiff;

  const trackA = typeof a.track_number === "number" && a.track_number > 0 ? a.track_number : 9999;
  const trackB = typeof b.track_number === "number" && b.track_number > 0 ? b.track_number : 9999;
  if (trackA !== trackB) return trackA - trackB;

  return String(a.title ?? "").localeCompare(String(b.title ?? ""), undefined, {
    sensitivity: "base",
  });
}

/**
 * Lê a tag de número de disco embutida em um arquivo de áudio via ffprobe.
 */
export async function readAudioDiscNumberFromFile(
  filePath: string,
): Promise<number | null> {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const { stdout } = await downloadCpuLimiter.run(() =>
      execFileAsync(
        "ffprobe",
        [
          "-v",
          "quiet",
          "-print_format",
          "json",
          "-show_entries",
          "format_tags=disc,DISC,TPOS,DISCNUMBER,discnumber",
          filePath,
        ],
        { timeout: 5000 },
      ),
    );
    const parsed = JSON.parse(stdout || "{}");
    const tags = parsed?.format?.tags || {};
    const raw =
      tags.disc ??
      tags.DISC ??
      tags.TPOS ??
      tags.DISCNUMBER ??
      tags.discnumber;
    if (raw === undefined || raw === null || String(raw).trim() === "") {
      return null;
    }
    return parseDiscNumber(raw);
  } catch {
    return null;
  }
}
