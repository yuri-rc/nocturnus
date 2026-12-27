export function isExternalRef(ref: string): boolean {
  return ref.startsWith("td:") || ref.startsWith("dz:");
}

export function getProviderNameFromRef(
  externalId: string,
): "tidal" | "deezer" | "external" {
  if (externalId.startsWith("td:")) return "tidal";
  if (externalId.startsWith("dz:")) return "deezer";
  return "external";
}

export function stripProviderPrefix(externalId: string): string {
  if (externalId.startsWith("td:") || externalId.startsWith("dz:")) {
    return externalId.slice(3);
  }
  return externalId;
}

export function formatExternalId(provider: string, rawId: string): string {
  if (rawId.startsWith("td:") || rawId.startsWith("dz:")) return rawId;
  if (provider === "tidal") return `td:${rawId}`;
  if (provider === "deezer") return `dz:${rawId}`;
  return rawId;
}

export function normLoose(value?: string | null): string {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
