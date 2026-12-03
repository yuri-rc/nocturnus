import { coverUrl, RetrospectivePayload } from "../../api/client";
import nocturnusLogotype from "../../assets/nocturnus_logotype.svg";

interface RetrospectiveSummaryCardProps {
  payload: RetrospectivePayload;
}

export function RetrospectiveSummaryCard({ payload }: RetrospectiveSummaryCardProps) {
  const topTrack = payload.topTracks[0];
  const topArtists = payload.topArtists.slice(0, 5);
  const topTracks = payload.topTracks.slice(0, 5);
  const heroCover = topTrack?.coverUrl ? coverUrl(topTrack.coverUrl, { trackId: topTrack.trackId }) : "";

  return (
    <div className="retro-summary-card-9x16">
      <div className="retro-summary-header">
        <img src={nocturnusLogotype} alt="Nocturnus" className="retro-summary-logo" />
        <span className="retro-summary-period">{payload.periodLabel.toUpperCase()}</span>
      </div>

      {heroCover && (
        <div className="retro-summary-hero">
          <img src={heroCover} alt={topTrack?.title || ""} className="retro-summary-hero-cover" />
          <div className="retro-summary-hero-info">
            <span className="retro-summary-label">MÚSICA #1</span>
            <strong className="retro-summary-hero-title">{topTrack?.title}</strong>
            <span className="retro-summary-hero-artist">{topTrack?.artistName}</span>
          </div>
        </div>
      )}

      <div className="retro-summary-columns">
        <div className="retro-summary-col">
          <h4>TOP ARTISTAS</h4>
          <ol>
            {topArtists.map((a) => (
              <li key={`${a.rank}-${a.name}`}>
                <span>{a.rank}.</span> {a.name}
              </li>
            ))}
          </ol>
        </div>
        <div className="retro-summary-col">
          <h4>TOP MÚSICAS</h4>
          <ol>
            {topTracks.map((t) => (
              <li key={`${t.rank}-${t.trackId}`}>
                <span>{t.rank}.</span> {t.title}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="retro-summary-footer">
        <div className="retro-summary-stat">
          <strong>{payload.totals.totalMinutes.toLocaleString("pt-BR")}</strong>
          <span>minutos ouvidos</span>
        </div>
        <div className="retro-summary-stat">
          <strong>{payload.totals.totalHours}h</strong>
          <span>{payload.totals.activeDays} dias ativos</span>
        </div>
      </div>
    </div>
  );
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 0 && ctx.measureText(out + "…").width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + "…";
}

export async function exportRetrospectiveSummaryPng(payload: RetrospectivePayload): Promise<void> {
  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Fundo escuro com gradientes Nocturnus
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#151515");
  bg.addColorStop(0.45, "#521A41");
  bg.addColorStop(0.8, "#9514D1");
  bg.addColorStop(1, "#151515");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.78, height * 0.2, 40, width * 0.78, height * 0.2, 620);
  glow.addColorStop(0, "rgba(253, 89, 202, 0.35)");
  glow.addColorStop(1, "rgba(253, 89, 202, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Cabeçalho
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 44px Outfit, sans-serif";
  ctx.fillText("NOCTURNUS", 84, 130);

  ctx.fillStyle = "#FD59CA";
  ctx.font = "600 28px Outfit, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(payload.periodLabel.toUpperCase(), width - 84, 128);
  ctx.textAlign = "left";

  // Capa #1
  const topTrack = payload.topTracks[0];
  const coverSrc = topTrack?.coverUrl
    ? coverUrl(topTrack.coverUrl, { trackId: topTrack.trackId })
    : "";
  const coverImg = await loadImage(coverSrc);

  const coverSize = 540;
  const coverX = (width - coverSize) / 2;
  const coverY = 220;

  ctx.save();
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 36);
  ctx.clip();
  if (coverImg) {
    ctx.drawImage(coverImg, coverX, coverY, coverSize, coverSize);
  } else {
    ctx.fillStyle = "#202020";
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
  }
  ctx.restore();

  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 36);
  ctx.stroke();

  // Música #1
  ctx.textAlign = "center";
  ctx.fillStyle = "#FD59CA";
  ctx.font = "700 24px Outfit, sans-serif";
  ctx.fillText("MÚSICA #1 DO PERÍODO", width / 2, 830);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 50px Outfit, sans-serif";
  ctx.fillText(truncateText(ctx, topTrack?.title || "—", 900), width / 2, 895);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "500 32px Outfit, sans-serif";
  ctx.fillText(truncateText(ctx, topTrack?.artistName || "", 860), width / 2, 945);
  ctx.textAlign = "left";

  // Card translúcido com Top 5 Artistas e Top 5 Músicas
  const boxX = 72;
  const boxY = 1020;
  const boxW = width - 144;
  const boxH = 540;
  ctx.fillStyle = "rgba(21, 21, 21, 0.72)";
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 32);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const colLeftX = boxX + 48;
  const colRightX = boxX + boxW / 2 + 24;
  const colMaxW = boxW / 2 - 72;

  ctx.fillStyle = "#FD59CA";
  ctx.font = "700 24px Outfit, sans-serif";
  ctx.fillText("TOP ARTISTAS", colLeftX, boxY + 64);
  ctx.fillText("TOP MÚSICAS", colRightX, boxY + 64);

  payload.topArtists.slice(0, 5).forEach((artist, i) => {
    const y = boxY + 135 + i * 76;
    ctx.fillStyle = "#FD59CA";
    ctx.font = "700 30px Outfit, sans-serif";
    ctx.fillText(`${artist.rank}`, colLeftX, y);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "600 30px Outfit, sans-serif";
    ctx.fillText(truncateText(ctx, artist.name, colMaxW - 44), colLeftX + 40, y);
  });

  payload.topTracks.slice(0, 5).forEach((track, i) => {
    const y = boxY + 135 + i * 76;
    ctx.fillStyle = "#FD59CA";
    ctx.font = "700 30px Outfit, sans-serif";
    ctx.fillText(`${track.rank}`, colRightX, y);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "600 30px Outfit, sans-serif";
    ctx.fillText(truncateText(ctx, track.title, colMaxW - 44), colRightX + 40, y);
  });

  // Rodapé com totais
  const footerY = 1650;
  ctx.fillStyle = "rgba(21, 21, 21, 0.78)";
  drawRoundedRect(ctx, boxX, footerY, boxW, 175, 28);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 56px Outfit, sans-serif";
  ctx.fillText(payload.totals.totalMinutes.toLocaleString("pt-BR"), boxX + 48, footerY + 86);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = "500 26px Outfit, sans-serif";
  ctx.fillText("minutos ouvidos", boxX + 48, footerY + 130);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FD59CA";
  ctx.font = "700 56px Outfit, sans-serif";
  ctx.fillText(`${payload.totals.totalHours}h`, boxX + boxW - 48, footerY + 86);
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = "500 26px Outfit, sans-serif";
  ctx.fillText(`${payload.totals.activeDays} dias ativos`, boxX + boxW - 48, footerY + 130);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png"),
  );
  if (!blob) return;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nocturnus-retrospectiva-${payload.periodKey}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
