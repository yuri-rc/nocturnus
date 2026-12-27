import crypto from "crypto";
import type Database from "better-sqlite3";
import {
  createLibraryArtistWithOptionalExternalLink,
  findAlbumWithArtistByExternalId,
  findAlbumWithArtistById,
  findArtistByExternalLink,
  findArtistById,
  findCatalogAlbumSummary,
  findCatalogArtistByNormName,
  findCatalogArtistName,
  listAllLocalArtists,
  listArtistExternalLinksOrdered,
  listCatalogAlbumsByTitleNorm,
  listLocalAlbumsWithDownloadCounts,
  upsertArtistExternalLink,
} from "../../infrastructure/repositories/catalogIdentityRepository.js";
import { domainEventBus, type DomainEventBus } from "../events/eventBus.js";
import { extractPrimaryArtist } from "./artistName.js";
import {
  formatExternalId,
  getProviderNameFromRef,
  isExternalRef,
  normLoose,
  stripProviderPrefix,
} from "./catalogRefHelpers.js";

export * from "./catalogRefHelpers.js";
export * from "./catalogMergeService.js";

export interface ResolvedArtistRef {
  localArtistId: string | null;
  externalId: string | null;
  provider: "tidal" | "deezer" | "external" | null;
  artistRow: any | null;
}

export function resolveArtistRef(
  db: Database.Database,
  ref: string,
  hintName?: string,
): ResolvedArtistRef {
  const cleanRef = String(ref || "").trim();
  if (!cleanRef) {
    return { localArtistId: null, externalId: null, provider: null, artistRow: null };
  }

  if (isExternalRef(cleanRef)) {
    const provider = getProviderNameFromRef(cleanRef);
    const rawId = stripProviderPrefix(cleanRef);
    const link = findArtistByExternalLink(db, provider, rawId, cleanRef);
    if (link) {
      return {
        localArtistId: link.artist_id,
        externalId: cleanRef,
        provider,
        artistRow: link,
      };
    }

    const candidateName = hintName || findCatalogArtistName(db, cleanRef);
    if (candidateName) {
      const targetNorm = normLoose(candidateName);
      const matched = listAllLocalArtists(db).find(
        (ar) => normLoose(ar.name) === targetNorm,
      );
      if (matched) {
        return {
          localArtistId: matched.id,
          externalId: cleanRef,
          provider,
          artistRow: matched,
        };
      }
    }

    return { localArtistId: null, externalId: cleanRef, provider, artistRow: null };
  }

  const artistRow = findArtistById(db, cleanRef);
  if (!artistRow) {
    return { localArtistId: null, externalId: null, provider: null, artistRow: null };
  }

  const bestLink = listArtistExternalLinksOrdered(db, cleanRef)[0];
  if (bestLink) {
    const extId = formatExternalId(bestLink.provider, bestLink.external_artist_id);
    return {
      localArtistId: artistRow.id,
      externalId: extId,
      provider: getProviderNameFromRef(extId),
      artistRow,
    };
  }

  const catMatch = findCatalogArtistByNormName(db, normLoose(artistRow.name));
  return {
    localArtistId: artistRow.id,
    externalId: catMatch?.external_id ?? null,
    provider: catMatch ? getProviderNameFromRef(catMatch.external_id) : null,
    artistRow,
  };
}

export interface ResolvedAlbumRef {
  localAlbumId: string | null;
  externalId: string | null;
  albumRow: any | null;
}

export function resolveAlbumRef(
  db: Database.Database,
  ref: string,
): ResolvedAlbumRef {
  const cleanRef = String(ref || "").trim();
  if (!cleanRef) {
    return { localAlbumId: null, externalId: null, albumRow: null };
  }

  if (isExternalRef(cleanRef)) {
    const byExtId = findAlbumWithArtistByExternalId(db, cleanRef);
    if (byExtId) {
      return { localAlbumId: byExtId.id, externalId: cleanRef, albumRow: byExtId };
    }

    const catAlbum = findCatalogAlbumSummary(db, cleanRef);
    if (catAlbum) {
      const targetKey = `${normLoose(catAlbum.artist_name)}::${normLoose(catAlbum.title)}`;
      const candidates = listLocalAlbumsWithDownloadCounts(db);
      const matched =
        candidates.find(
          (row) =>
            Number(row.downloaded_tracks || 0) > 0 &&
            `${normLoose(row.artist_name)}::${normLoose(row.title)}` === targetKey,
        ) ||
        candidates.find(
          (row) =>
            `${normLoose(row.artist_name)}::${normLoose(row.title)}` === targetKey,
        );
      if (matched) {
        return { localAlbumId: matched.id, externalId: cleanRef, albumRow: matched };
      }
    }

    return { localAlbumId: null, externalId: cleanRef, albumRow: null };
  }

  const albumRow = findAlbumWithArtistById(db, cleanRef);
  if (!albumRow) {
    return { localAlbumId: null, externalId: null, albumRow: null };
  }
  if (albumRow.external_id) {
    return { localAlbumId: albumRow.id, externalId: albumRow.external_id, albumRow };
  }

  const artistNorm = normLoose(albumRow.artist_name);
  const foundCat = listCatalogAlbumsByTitleNorm(db, normLoose(albumRow.title)).find(
    (c) => normLoose(c.artist_name) === artistNorm,
  );
  return {
    localAlbumId: albumRow.id,
    externalId: foundCat?.external_id ?? null,
    albumRow,
  };
}

export function materializeArtistForAction(
  db: Database.Database,
  params: { externalId: string; name: string; imageUrl?: string | null },
  options?: { eventBus?: Pick<DomainEventBus, "emit"> },
): string {
  const primaryName = extractPrimaryArtist(params.name) || params.name;
  const existing = resolveArtistRef(db, params.externalId, primaryName);
  const provider = getProviderNameFromRef(params.externalId);
  const rawExtId = stripProviderPrefix(params.externalId);
  const now = Math.floor(Date.now() / 1000);
  const externalLink =
    provider === "tidal" || provider === "deezer"
      ? { provider, externalArtistId: rawExtId, matchedName: primaryName }
      : undefined;

  if (existing.localArtistId) {
    if (externalLink) {
      upsertArtistExternalLink(db, {
        artistId: existing.localArtistId,
        provider: externalLink.provider,
        externalArtistId: externalLink.externalArtistId,
        matchedName: externalLink.matchedName,
        updatedAt: now,
      });
    }
    return existing.localArtistId;
  }

  const artistId = crypto.randomUUID();
  createLibraryArtistWithOptionalExternalLink(db, {
    artistId,
    name: primaryName,
    createdAt: now,
    externalLink,
  });

  const bus = options?.eventBus ?? domainEventBus;
  bus.emit("artist:library-ready", { artistId, artistName: primaryName });

  return artistId;
}
