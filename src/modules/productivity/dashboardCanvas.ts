import fs from "fs";
import path from "path";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

export interface DashboardRenderData {
  username: string;
  todayFocusSeconds: number;
  weekFocusSeconds: number;
  allTimeFocusSeconds: number;
  avgSessionMinutes: number;
  completedToday: number;
  totalToday: number;
  remainingToday: number;
  dailyProgressPct: number;
  weeklyDays: Array<{ label: string; status: "done" | "today_done" | "today" | "empty" }>;
  currentStreak: number;
  bestStreak: number;
  dailyGoal: string | null;
  weeklyGoal: string | null;
}

function formatDurationShort(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  if (mins <= 0) return "0m";
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0 && remMins > 0) return `${hrs}h ${remMins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${remMins}m`;
}

function truncateText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(out + "...").width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.trimEnd() + "...";
}

function drawRoundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPanel(ctx: SKRSContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = "rgba(42, 33, 72, 0.84)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(139, 92, 246, 0.35)";
  ctx.stroke();
  ctx.restore();
}

function drawDivider(ctx: SKRSContext2D, x: number, y1: number, y2: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.22)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x, y1);
  ctx.lineTo(x, y2);
  ctx.stroke();
  ctx.restore();
}

export async function renderDashboardImage(data: DashboardRenderData): Promise<Buffer> {
  const width = 920;
  const height = 820;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // 1. Background (dark charcoal-violet gradient)
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, "#231a3d");
  bgGrad.addColorStop(0.55, "#1a142d");
  bgGrad.addColorStop(1, "#151024");
  drawRoundedRect(ctx, 0, 0, width, height, 24);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Soft top-right glow
  const glow = ctx.createRadialGradient(width - 130, 75, 10, width - 130, 75, 220);
  glow.addColorStop(0, "rgba(192, 132, 252, 0.28)");
  glow.addColorStop(1, "rgba(192, 132, 252, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 240);

  // Outer glowing border
  drawRoundedRect(ctx, 2, 2, width - 4, height - 4, 22);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "rgba(168, 85, 247, 0.5)";
  ctx.stroke();

  // 2. Header
  // Sparkle icon
  ctx.fillStyle = "#c084fc";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("✦", 36, 62);

  // Title: "Your Productivity Dashboard"
  ctx.font = "bold 32px sans-serif";
  ctx.fillStyle = "#f8fafc";
  const prefix = "Your ";
  ctx.fillText(prefix, 74, 62);
  const prefixW = ctx.measureText(prefix).width;

  const highlight = "Productivity ";
  ctx.fillStyle = "#e879f9";
  ctx.fillText(highlight, 74 + prefixW, 62);
  const highlightW = ctx.measureText(highlight).width;

  ctx.fillStyle = "#f8fafc";
  ctx.fillText("Dashboard", 74 + prefixW + highlightW, 62);

  // Subtitle
  ctx.font = "500 18px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  ctx.fillText(`A little progress every day  •  ${data.username}`, 38, 96);

  // Mascot artwork in top-right
  const mascotCandidates = [
    path.join(process.cwd(), "assets", "images", "enzo_night_cat.png"),
    path.join(process.cwd(), "assets", "images", "enzo_timer_cat.png"),
    path.join(process.cwd(), "assets", "images", "enzo_mascot.png")
  ];
  const mascotPath = mascotCandidates.find(p => fs.existsSync(p));
  if (mascotPath) {
    try {
      const img = await loadImage(mascotPath);
      ctx.save();
      drawRoundedRect(ctx, width - 178, 18, 142, 102, 16);
      ctx.clip();
      ctx.drawImage(img, width - 178, 14, 142, 110);
      ctx.restore();
    } catch {
      // Ignore if image fails to load
    }
  }

  // 3. Panel 1: Today's Snapshot (y: 128, h: 175)
  const px = 32;
  const pw = width - 64;
  drawPanel(ctx, px, 128, pw, 175);

  ctx.font = "bold 20px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("📅  Today's Snapshot", px + 22, 162);

  // Left: Focus Time
  ctx.save();
  ctx.beginPath();
  ctx.arc(px + 54, 206, 22, 0, Math.PI * 2);
  ctx.fillStyle = "#c084fc";
  ctx.fill();
  ctx.strokeStyle = "#1e1633";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(px + 54, 206);
  ctx.lineTo(px + 54, 194);
  ctx.moveTo(px + 54, 206);
  ctx.lineTo(px + 63, 211);
  ctx.stroke();
  ctx.restore();

  ctx.font = "500 15px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Focus Time", px + 90, 194);
  ctx.font = "bold 32px sans-serif";
  ctx.fillStyle = "#d8b4fe";
  ctx.fillText(formatDurationShort(data.todayFocusSeconds), px + 90, 228);

  drawDivider(ctx, width / 2 - 10, 178, 232);

  // Right: Tasks Completed
  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2 + 38, 206, 22, 0, Math.PI * 2);
  ctx.fillStyle = "#4ade80";
  ctx.fill();
  ctx.strokeStyle = "#1e1633";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(width / 2 + 28, 206);
  ctx.lineTo(width / 2 + 36, 214);
  ctx.lineTo(width / 2 + 49, 198);
  ctx.stroke();
  ctx.restore();

  ctx.font = "500 15px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Tasks Completed", width / 2 + 74, 194);
  ctx.font = "bold 32px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`${data.completedToday} / ${data.totalToday}`, width / 2 + 74, 228);

  // Daily Progress Bar
  ctx.font = "600 15px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Daily Progress", px + 24, 266);

  const barX = px + 148;
  const barY = 252;
  const barW = pw - 230;
  const barH = 16;

  drawRoundedRect(ctx, barX, barY, barW, barH, 8);
  ctx.fillStyle = "rgba(15, 12, 28, 0.7)";
  ctx.fill();

  const fillW = Math.max(data.dailyProgressPct > 0 ? 16 : 0, Math.round((barW * data.dailyProgressPct) / 100));
  if (fillW > 0) {
    const barGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
    barGrad.addColorStop(0, "#a855f7");
    barGrad.addColorStop(1, "#e879f9");
    drawRoundedRect(ctx, barX, barY, fillW, barH, 8);
    ctx.fillStyle = barGrad;
    ctx.fill();
  }

  ctx.font = "bold 18px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(`${data.dailyProgressPct}%`, barX + barW + 16, 266);

  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  const remLabel =
    data.remainingToday === 0
      ? "• All tasks completed!"
      : `• ${data.remainingToday} task${data.remainingToday === 1 ? "" : "s"} remaining`;
  const remW = ctx.measureText(remLabel).width;
  ctx.fillText(remLabel, (width - remW) / 2, 290);

  // 4. Panel 2: Focus Time (y: 320, h: 132)
  drawPanel(ctx, px, 320, pw, 132);
  ctx.font = "bold 20px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("⏱️  Focus Time", px + 22, 354);

  const focusCols = [
    { label: "Today", value: formatDurationShort(data.todayFocusSeconds) },
    { label: "This Week", value: formatDurationShort(data.weekFocusSeconds) },
    { label: "All-Time", value: formatDurationShort(data.allTimeFocusSeconds) },
    { label: "Avg Session", value: `${data.avgSessionMinutes} min` }
  ];
  const colW = pw / 4;
  focusCols.forEach((col, i) => {
    const cx = px + i * colW;
    if (i > 0) drawDivider(ctx, cx, 372, 434);
    ctx.font = "500 14px sans-serif";
    ctx.fillStyle = "#c4b5fd";
    const lw = ctx.measureText(col.label).width;
    ctx.fillText(col.label, cx + (colW - lw) / 2, 392);

    ctx.font = "bold 26px sans-serif";
    ctx.fillStyle = "#f8fafc";
    const vw = ctx.measureText(col.value).width;
    ctx.fillText(col.value, cx + (colW - vw) / 2, 428);
  });

  // 5. Panel 3: Weekly Activity (y: 468, h: 136)
  drawPanel(ctx, px, 468, pw, 136);
  ctx.font = "bold 20px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("📊  Weekly Activity", px + 22, 502);

  data.weeklyDays.forEach((day, i) => {
    const cx = px + 52 + i * 62;
    ctx.font = "600 14px sans-serif";
    ctx.fillStyle = "#cbd5e1";
    const dlw = ctx.measureText(day.label).width;
    ctx.fillText(day.label, cx - dlw / 2, 532);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, 562, 16, 0, Math.PI * 2);
    if (day.status === "done" || day.status === "today_done") {
      ctx.fillStyle = "#4ade80";
      ctx.fill();
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(cx - 6, 562);
      ctx.lineTo(cx - 1, 567);
      ctx.lineTo(cx + 7, 557);
      ctx.stroke();
    } else if (day.status === "today") {
      ctx.fillStyle = "#a855f7";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px sans-serif";
      ctx.fillText("★", cx - 7, 568);
    } else {
      ctx.fillStyle = "rgba(148, 163, 184, 0.28)";
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "bold 18px sans-serif";
      ctx.fillText("–", cx - 5, 568);
    }
    ctx.restore();
  });

  drawDivider(ctx, px + 485, 514, 584);

  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("🔥 Current Streak", px + 515, 540);
  ctx.font = "bold 24px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`${data.currentStreak} ${data.currentStreak === 1 ? "Day" : "Days"}`, px + 515, 574);

  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("🏆 Best Streak", px + 695, 540);
  ctx.font = "bold 24px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`${data.bestStreak} ${data.bestStreak === 1 ? "Day" : "Days"}`, px + 695, 574);

  // 6. Panel 4: Current Goals (y: 620, h: 136)
  drawPanel(ctx, px, 620, pw, 136);
  ctx.font = "bold 20px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("🎯  Current Goals", px + 22, 654);

  // Daily Goal
  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  ctx.fillText("Daily Goal", px + 30, 686);
  ctx.font = "bold 18px sans-serif";
  ctx.fillStyle = data.dailyGoal ? "#f8fafc" : "#94a3b8";
  ctx.fillText(
    truncateText(ctx, data.dailyGoal ?? "Not set — use /goals", 270),
    px + 30,
    716
  );

  drawDivider(ctx, px + 335, 672, 736);

  // Weekly Objective
  ctx.font = "500 14px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  ctx.fillText("🚀 Weekly Objective", px + 362, 686);
  ctx.font = "bold 18px sans-serif";
  ctx.fillStyle = data.weeklyGoal ? "#f8fafc" : "#94a3b8";
  ctx.fillText(
    truncateText(ctx, data.weeklyGoal ?? "Not set — use /goals", 270),
    px + 362,
    716
  );

  // Cute slanted note on right
  ctx.save();
  ctx.translate(px + 735, 702);
  ctx.rotate(-0.14);
  ctx.font = "italic bold 20px sans-serif";
  ctx.fillStyle = "#e9d5ff";
  ctx.fillText("You're", -25, -8);
  ctx.fillText("doing great! ♡", -52, 18);
  ctx.restore();

  // 7. Footer
  const footerText = "Small daily wins compound. 🌱";
  ctx.font = "500 16px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  const fw = ctx.measureText(footerText).width;
  ctx.fillText(footerText, (width - fw) / 2, 792);

  return canvas.toBuffer("image/png");
}
