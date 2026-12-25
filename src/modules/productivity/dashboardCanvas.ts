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
  drawRoundedRect(ctx, x, y, w, h, 20);
  ctx.fillStyle = "rgba(40, 31, 70, 0.9)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(167, 139, 250, 0.38)";
  ctx.stroke();
  ctx.restore();
}

function drawVDivider(ctx: SKRSContext2D, x: number, y1: number, y2: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.25)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y1);
  ctx.lineTo(x, y2);
  ctx.stroke();
  ctx.restore();
}

function drawHDivider(ctx: SKRSContext2D, x1: number, x2: number, y: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.22)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export async function renderDashboardImage(data: DashboardRenderData): Promise<Buffer> {
  // 780x1140 readability-first canvas: large fonts + tall cards stay crisp at Discord's ~480px preview width
  const width = 780;
  const height = 1140;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // 1. Background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, "#231a3d");
  bgGrad.addColorStop(0.55, "#19132b");
  bgGrad.addColorStop(1, "#140f22");
  drawRoundedRect(ctx, 0, 0, width, height, 28);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  const glow = ctx.createRadialGradient(width - 110, 80, 10, width - 110, 80, 220);
  glow.addColorStop(0, "rgba(192, 132, 252, 0.28)");
  glow.addColorStop(1, "rgba(192, 132, 252, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 240);

  drawRoundedRect(ctx, 2, 2, width - 4, height - 4, 26);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(168, 85, 247, 0.55)";
  ctx.stroke();

  // 2. Header (y: 0..138)
  ctx.fillStyle = "#e879f9";
  ctx.font = "bold 34px sans-serif";
  ctx.fillText("✦", 34, 64);

  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#ffffff";
  const prefix = "Your ";
  ctx.fillText(prefix, 74, 64);
  const prefixW = ctx.measureText(prefix).width;

  ctx.fillStyle = "#e879f9";
  const mid = "Productivity ";
  ctx.fillText(mid, 74 + prefixW, 64);
  const midW = ctx.measureText(mid).width;

  ctx.fillStyle = "#ffffff";
  ctx.fillText("Dashboard", 74 + prefixW + midW, 64);

  ctx.font = "600 20px sans-serif";
  ctx.fillStyle = "#d8b4fe";
  ctx.fillText(`${data.username}  •  A little progress every day 🌱`, 36, 102);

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
      drawRoundedRect(ctx, width - 156, 20, 124, 96, 18);
      ctx.clip();
      ctx.drawImage(img, width - 156, 16, 124, 104);
      ctx.restore();
    } catch {
      // Ignore if image fails to load
    }
  }

  const px = 30;
  const pw = width - 60;

  // 3. Panel 1: Today's Snapshot (y: 136, h: 244)
  drawPanel(ctx, px, 136, pw, 244);

  ctx.font = "bold 25px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("📅  Today's Snapshot", px + 26, 180);

  // Left: Focus Time
  ctx.save();
  ctx.beginPath();
  ctx.arc(px + 58, 238, 26, 0, Math.PI * 2);
  ctx.fillStyle = "#c084fc";
  ctx.fill();
  ctx.strokeStyle = "#19132b";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(px + 58, 238);
  ctx.lineTo(px + 58, 223);
  ctx.moveTo(px + 58, 238);
  ctx.lineTo(px + 69, 244);
  ctx.stroke();
  ctx.restore();

  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Focus Time", px + 100, 224);
  ctx.font = "bold 44px sans-serif";
  ctx.fillStyle = "#e9d5ff";
  ctx.fillText(formatDurationShort(data.todayFocusSeconds), px + 100, 272);

  drawVDivider(ctx, width / 2, 202, 280);

  // Right: Tasks Completed
  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2 + 46, 238, 26, 0, Math.PI * 2);
  ctx.fillStyle = "#4ade80";
  ctx.fill();
  ctx.strokeStyle = "#14532d";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(width / 2 + 34, 238);
  ctx.lineTo(width / 2 + 43, 247);
  ctx.lineTo(width / 2 + 59, 229);
  ctx.stroke();
  ctx.restore();

  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Tasks Completed", width / 2 + 88, 224);
  ctx.font = "bold 44px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${data.completedToday} / ${data.totalToday}`, width / 2 + 88, 272);

  // Progress bar row
  ctx.font = "600 20px sans-serif";
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText("Daily Progress", px + 26, 326);

  const barX = px + 184;
  const barY = 307;
  const barW = pw - 284;
  const barH = 24;

  drawRoundedRect(ctx, barX, barY, barW, barH, 12);
  ctx.fillStyle = "rgba(15, 12, 28, 0.78)";
  ctx.fill();

  const fillW = Math.max(data.dailyProgressPct > 0 ? 24 : 0, Math.round((barW * data.dailyProgressPct) / 100));
  if (fillW > 0) {
    const barGrad = ctx.createLinearGradient(barX, barY, barX + fillW, barY);
    barGrad.addColorStop(0, "#a855f7");
    barGrad.addColorStop(1, "#e879f9");
    drawRoundedRect(ctx, barX, barY, fillW, barH, 12);
    ctx.fillStyle = barGrad;
    ctx.fill();
  }

  ctx.font = "bold 24px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(`${data.dailyProgressPct}%`, barX + barW + 18, 327);

  ctx.font = "600 18px sans-serif";
  ctx.fillStyle = "#d8b4fe";
  const remLabel =
    data.remainingToday === 0
      ? "✨ All tasks completed!"
      : `• ${data.remainingToday} task${data.remainingToday === 1 ? "" : "s"} remaining`;
  const remW = ctx.measureText(remLabel).width;
  ctx.fillText(remLabel, (width - remW) / 2, 362);

  // 4. Panel 2: Focus Time 2x2 Grid (y: 400, h: 224)
  drawPanel(ctx, px, 400, pw, 224);
  ctx.font = "bold 25px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("⏱️  Focus Time", px + 26, 444);

  const focusItems = [
    { label: "Today", value: formatDurationShort(data.todayFocusSeconds), col: 0, row: 0 },
    { label: "This Week", value: formatDurationShort(data.weekFocusSeconds), col: 1, row: 0 },
    { label: "All-Time", value: formatDurationShort(data.allTimeFocusSeconds), col: 0, row: 1 },
    { label: "Avg Session", value: `${data.avgSessionMinutes} min`, col: 1, row: 1 }
  ];

  drawVDivider(ctx, width / 2, 464, 602);
  drawHDivider(ctx, px + 26, px + pw - 26, 536);

  focusItems.forEach(item => {
    const cellX = item.col === 0 ? px + 34 : width / 2 + 34;
    const labelY = item.row === 0 ? 482 : 566;
    const valueY = item.row === 0 ? 520 : 604;

    ctx.font = "600 19px sans-serif";
    ctx.fillStyle = "#c4b5fd";
    ctx.fillText(item.label, cellX, labelY);

    ctx.font = "bold 34px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(item.value, cellX, valueY);
  });

  // 5. Panel 3: Weekly Activity (y: 644, h: 224)
  drawPanel(ctx, px, 644, pw, 224);
  ctx.font = "bold 25px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("📊  Weekly Activity", px + 26, 688);

  // 7 day circles spread evenly across full width
  const daySpacing = (pw - 100) / 6;
  data.weeklyDays.forEach((day, i) => {
    const cx = px + 50 + i * daySpacing;
    ctx.font = "bold 19px sans-serif";
    ctx.fillStyle = "#e2e8f0";
    const dlw = ctx.measureText(day.label).width;
    ctx.fillText(day.label, cx - dlw / 2, 724);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, 760, 21, 0, Math.PI * 2);
    if (day.status === "done" || day.status === "today_done") {
      ctx.fillStyle = "#4ade80";
      ctx.fill();
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(cx - 8, 760);
      ctx.lineTo(cx - 2, 766);
      ctx.lineTo(cx + 9, 753);
      ctx.stroke();
    } else if (day.status === "today") {
      ctx.fillStyle = "#a855f7";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px sans-serif";
      ctx.fillText("★", cx - 9, 767);
    } else {
      ctx.fillStyle = "rgba(148, 163, 184, 0.28)";
      ctx.fill();
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText("–", cx - 6, 767);
    }
    ctx.restore();
  });

  drawHDivider(ctx, px + 26, px + pw - 26, 798);

  // Streaks row below
  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("🔥 Current Streak", px + 34, 826);
  ctx.font = "bold 32px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${data.currentStreak} ${data.currentStreak === 1 ? "Day" : "Days"}`, px + 34, 858);

  drawVDivider(ctx, width / 2, 808, 858);

  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("🏆 Best Streak", width / 2 + 34, 826);
  ctx.font = "bold 32px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${data.bestStreak} ${data.bestStreak === 1 ? "Day" : "Days"}`, width / 2 + 34, 858);

  // 6. Panel 4: Current Goals (y: 888, h: 190)
  drawPanel(ctx, px, 888, pw, 190);
  ctx.font = "bold 25px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("🎯  Current Goals", px + 26, 932);

  // Daily Goal (full width)
  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  ctx.fillText("Daily Goal", px + 30, 968);
  ctx.font = "bold 24px sans-serif";
  ctx.fillStyle = data.dailyGoal ? "#ffffff" : "#94a3b8";
  ctx.fillText(
    truncateText(ctx, data.dailyGoal ?? "Not set — use /goals", pw - 64),
    px + 30,
    998
  );

  drawHDivider(ctx, px + 26, px + pw - 26, 1014);

  // Weekly Objective (full width)
  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#c4b5fd";
  ctx.fillText("🚀 Weekly Objective", px + 30, 1040);
  ctx.font = "bold 24px sans-serif";
  ctx.fillStyle = data.weeklyGoal ? "#ffffff" : "#94a3b8";
  ctx.fillText(
    truncateText(ctx, data.weeklyGoal ?? "Not set — use /goals", pw - 64),
    px + 30,
    1068
  );

  // 7. Footer
  const footerText = "Small daily wins compound. 🌱";
  ctx.font = "600 20px sans-serif";
  ctx.fillStyle = "#d8b4fe";
  const fw = ctx.measureText(footerText).width;
  ctx.fillText(footerText, (width - fw) / 2, 1116);

  return canvas.toBuffer("image/png");
}
