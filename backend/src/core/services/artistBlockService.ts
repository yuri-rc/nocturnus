import type Database from "better-sqlite3";
import { getDb, nowSeconds } from "../../infrastructure/database/client.js";
import {
  deleteBlockedArtist,
  findLocalArtistIdentifiers,
  listBlockedArtists,
  removeBlockedArtistFromUserRadios,
  removeBlockedArtistFromUserWeeklyDiscovery,
  upsertBlockedArtist,
} from "../../infrastructure/repositories/radioRepository.js";
import {
  buildBlockedLookup,
  isArtistBlocked,
  normalizeArtistName,
  type BlockedArtistLookup,
  type BlockedArtistRow,
} from "./radioNormalization.js";
import { recalculateRadioCounters } from "./radioGenerationService.js";

export { isArtistBlocked };

export function getBlockedArtists(
  userId: string,
  dbOverride?: Database.Database,
): BlockedArtistRow[] {
  return listBlockedArtists(userId, dbOverride ?? getDb());
}

export function getBlockedSet(
  userId: string,
  dbOverride?: Database.Database,
): BlockedArtistLookup {
  return buildBlockedLookup(getBlockedArtists(userId, dbOverride));
}

export function blockArtistForUser(
  userId: string,
  input: { artistName: string; mbid?: string | null; deezerId?: number | null },
): { blocked: BlockedArtistRow; removedRadioTracks: number } {
  const cleanName = String(input.artistName || "").trim();
  const norm = normalizeArtistName(cleanName);
  if (!norm) {
    throw new Error("artistName is required");
  }

  // Enriquecer com mbid / deezer_id local se disponível
  const localArtist = findLocalArtistIdentifiers(cleanName);
  const mbid = input.mbid ?? localArtist?.mbid ?? null;
  const deezerId = input.deezerId ?? localArtist?.deezer_id ?? null;
  const now = nowSeconds();

  const blocked = upsertBlockedArtist(
    userId,
    norm,
    cleanName,
    mbid,
    deezerId,
    now,
  );

  // Remover imediatamente faixas deste artista de todas as rádios ativas DO USUÁRIO ATUAL
  const { affectedRadioIds, removedCount } = removeBlockedArtistFromUserRadios(
    userId,
    norm,
  );
  for (const radioId of affectedRadioIds) {
    recalculateRadioCounters(radioId);
  }

  // Remover também da Descobertas da Semana ativa do usuário atual (SPEC-28)
  const removedWeeklyTracks = removeBlockedArtistFromUserWeeklyDiscovery(
    userId,
    norm,
    now,
  );

  return { blocked, removedRadioTracks: removedCount + removedWeeklyTracks };
}

export function unblockArtistForUser(
  userId: string,
  artistNameNorm: string,
): boolean {
  const norm =
    normalizeArtistName(artistNameNorm) || artistNameNorm.trim().toLowerCase();
  return deleteBlockedArtist(userId, norm);
}
