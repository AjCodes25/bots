import fs from "fs";
import path from "path";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

export interface TaskCardItem {
  title: string;
  priority: string;
  estimatedMinutes: number | null;
  recordedSeconds: number;
  deadlineLabel: string | null;
  isOverdue: boolean;
  isCompleted: boolean;
}

export interface TaskBoardRenderData {
  username: string;
  activeTasks: TaskCardItem[];
  completedTasks: TaskCardItem[];
  overflowActiveCount: number;
  overflowCompletedCount: number;
  activeTimerBanner: {
    label: string;
    isRunning: boolean;
    recordedSeconds: number;
    targetSeconds: number;
    statusText: string;
  } | null;
  todayFocusSeconds: number;
  completedCount: number;
  totalCount: number;
  remainingCount: number;
  currentStreak: number;
}

function formatSec(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s === 0) return "0m";
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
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

function drawPill(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  text: string,
  bgColor: string,
  textColor: string,
  borderColor = "rgba(167, 139, 250, 0.35)"
): number {
  ctx.save();
  ctx.font = "600 16px sans-serif";
  const textW = ctx.measureText(text).width;
  const pillW = textW + 24;
  const pillH = 30;
  drawRoundedRect(ctx, x, y, pillW, pillH, 15);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.fillText(text, x + 12, y + 20);
  ctx.restore();
  return pillW;
}

export async function renderTaskBoardImage(data: TaskBoardRenderData): Promise<Buffer> {
  const width = 820;
  const px = 28;
  const pw = width - px * 2;

  const headerH = 136;
  const activeCount = Math.max(1, data.activeTasks.length);
  const activeCardHeights = data.activeTasks.map(t => (t.deadlineLabel ? 102 : 76));
  const activeSectionH =
    data.activeTasks.length > 0
      ? activeCardHeights.reduce((a, b) => a + b + 12, 0) + (data.overflowActiveCount > 0 ? 30 : 0)
      : 76 + 12;

  const completedSectionH =
    data.completedTasks.length > 0
      ? 40 + data.completedTasks.length * (64 + 10) + (data.overflowCompletedCount > 0 ? 28 : 0) + 8
      : 0;

  const timerSectionH = data.activeTimerBanner ? 104 : 0;
  const summaryH = 74;
  const bottomPad = 24;

  const height = headerH + activeSectionH + completedSectionH + timerSectionH + summaryH + bottomPad;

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

  const glow = ctx.createRadialGradient(width - 110, 75, 10, width - 110, 75, 220);
  glow.addColorStop(0, "rgba(192, 132, 252, 0.28)");
  glow.addColorStop(1, "rgba(192, 132, 252, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 230);

  drawRoundedRect(ctx, 2, 2, width - 4, height - 4, 26);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(168, 85, 247, 0.55)";
  ctx.stroke();

  // 2. Header
  // Clipboard icon badge
  ctx.save();
  drawRoundedRect(ctx, 32, 28, 56, 62, 14);
  ctx.fillStyle = "rgba(192, 132, 252, 0.22)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(216, 180, 254, 0.55)";
  ctx.stroke();
  ctx.font = "bold 30px sans-serif";
  ctx.fillStyle = "#e9d5ff";
  ctx.fillText("📋", 43, 69);
  ctx.restore();

  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#ffffff";
  const p1 = "Your ";
  ctx.fillText(p1, 104, 62);
  const p1w = ctx.measureText(p1).width;

  ctx.fillStyle = "#e879f9";
  const p2 = "Daily ";
  ctx.fillText(p2, 104 + p1w, 62);
  const p2w = ctx.measureText(p2).width;

  ctx.fillStyle = "#ffffff";
  ctx.fillText("Tasks", 104 + p1w + p2w, 62);

  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#d8b4fe";
  ctx.fillText(`${data.username}  •  Let's get things done! ✨`, 104, 96);

  // Mascot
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
      drawRoundedRect(ctx, width - 160, 18, 128, 98, 18);
      ctx.clip();
      ctx.drawImage(img, width - 160, 14, 128, 106);
      ctx.restore();
    } catch {
      // Ignore image load error
    }
  }

  let y = headerH;

  // 3. Active Tasks
  if (data.activeTasks.length === 0) {
    drawRoundedRect(ctx, px, y, pw, 76, 18);
    ctx.fillStyle = "rgba(42, 33, 72, 0.85)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(167, 139, 250, 0.35)";
    ctx.stroke();

    ctx.font = "600 21px sans-serif";
    ctx.fillStyle = "#d8b4fe";
    ctx.fillText("✨ All caught up! No active tasks right now.", px + 26, y + 46);
    y += 88;
  } else {
    data.activeTasks.forEach((task, idx) => {
      const ch = activeCardHeights[idx]!;
      drawRoundedRect(ctx, px, y, pw, ch, 18);
      ctx.fillStyle = "rgba(42, 33, 72, 0.88)";
      ctx.fill();
      ctx.lineWidth = 1.75;
      ctx.strokeStyle = task.isOverdue
        ? "rgba(248, 113, 113, 0.55)"
        : "rgba(167, 139, 250, 0.38)";
      ctx.stroke();

      // Checkbox square
      ctx.save();
      drawRoundedRect(ctx, px + 20, y + 22, 30, 30, 8);
      ctx.fillStyle = "rgba(25, 19, 43, 0.65)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#d8b4fe";
      ctx.stroke();
      ctx.restore();

      // Task Title
      ctx.font = "bold 22px sans-serif";
      ctx.fillStyle = "#ffffff";
      const titleMaxW = 290;
      ctx.fillText(truncateText(ctx, task.title, titleMaxW), px + 66, y + 45);

      // Right-side pills: Priority | Est | Recorded
      let pillX = px + 368;
      const pillY = y + 22;

      const prio = task.priority.toLowerCase();
      const prioBg =
        prio === "high"
          ? "rgba(239, 68, 68, 0.22)"
          : prio === "medium"
          ? "rgba(245, 158, 11, 0.22)"
          : "rgba(56, 189, 248, 0.22)";
      const prioFg =
        prio === "high" ? "#fca5a5" : prio === "medium" ? "#fde68a" : "#bae6fd";
      const prioIcon = prio === "high" ? "⚡" : prio === "medium" ? "🔸" : "🔹";
      pillX += drawPill(ctx, pillX, pillY, `${prioIcon} ${task.priority}`, prioBg, prioFg) + 8;

      if (task.estimatedMinutes && task.estimatedMinutes > 0) {
        pillX +=
          drawPill(
            ctx,
            pillX,
            pillY,
            `🕒 Est: ${task.estimatedMinutes}m`,
            "rgba(30, 24, 54, 0.9)",
            "#e2e8f0"
          ) + 8;
      }

      drawPill(
        ctx,
        pillX,
        pillY,
        `▶ ${formatSec(task.recordedSeconds)}`,
        "rgba(139, 92, 246, 0.25)",
        "#e9d5ff"
      );

      // Second line: Deadline badge if present
      if (task.deadlineLabel) {
        drawPill(
          ctx,
          px + 66,
          y + 60,
          `📅 ${task.deadlineLabel}`,
          task.isOverdue ? "rgba(239, 68, 68, 0.24)" : "rgba(30, 24, 54, 0.88)",
          task.isOverdue ? "#fca5a5" : "#d8b4fe",
          task.isOverdue ? "rgba(248, 113, 113, 0.5)" : "rgba(167, 139, 250, 0.35)"
        );
      }

      y += ch + 12;
    });

    if (data.overflowActiveCount > 0) {
      ctx.font = "600 17px sans-serif";
      ctx.fillStyle = "#c4b5fd";
      ctx.fillText(`+${data.overflowActiveCount} more active task(s) — use /incomplete to view all`, px + 8, y + 18);
      y += 30;
    }
  }

  // 4. Completed Today Section
  if (data.completedTasks.length > 0) {
    ctx.font = "bold 22px sans-serif";
    ctx.fillStyle = "#86efac";
    ctx.fillText(`✅  Completed Today (${data.completedCount})`, px + 6, y + 26);
    y += 40;

    for (const task of data.completedTasks) {
      drawRoundedRect(ctx, px, y, pw, 64, 16);
      ctx.fillStyle = "rgba(30, 44, 48, 0.68)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(74, 222, 128, 0.38)";
      ctx.stroke();

      // Green check circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(px + 34, y + 32, 14, 0, Math.PI * 2);
      ctx.fillStyle = "#4ade80";
      ctx.fill();
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(px + 27, y + 32);
      ctx.lineTo(px + 32, y + 37);
      ctx.lineTo(px + 41, y + 27);
      ctx.stroke();
      ctx.restore();

      ctx.font = "600 20px sans-serif";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(truncateText(ctx, task.title, 440), px + 62, y + 39);

      const recText = `▶ Recorded: ${formatSec(task.recordedSeconds)}`;
      drawPill(
        ctx,
        px + pw - 196,
        y + 17,
        recText,
        "rgba(74, 222, 128, 0.16)",
        "#bbf7d0",
        "rgba(74, 222, 128, 0.4)"
      );

      y += 74;
    }

    if (data.overflowCompletedCount > 0) {
      ctx.font = "600 17px sans-serif";
      ctx.fillStyle = "#86efac";
      ctx.fillText(`+${data.overflowCompletedCount} more completed — use /completed to view all`, px + 8, y + 18);
      y += 28;
    }
    y += 8;
  }

  // 5. Active Timer Banner (bottom, right above summary)
  if (data.activeTimerBanner) {
    const b = data.activeTimerBanner;
    drawRoundedRect(ctx, px, y, pw, 90, 18);
    ctx.fillStyle = "rgba(56, 36, 94, 0.9)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = b.isRunning ? "rgba(74, 222, 128, 0.6)" : "rgba(250, 204, 21, 0.6)";
    ctx.stroke();

    ctx.font = "bold 21px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(
      `⏱️  ${truncateText(ctx, b.label, 380)}  •  ${b.isRunning ? "🟢 Running" : "🟡 Paused"}`,
      px + 22,
      y + 34
    );

    ctx.font = "600 18px sans-serif";
    ctx.fillStyle = "#d8b4fe";
    ctx.fillText(b.statusText, px + 22, y + 66);

    const pct = Math.min(100, Math.round((b.recordedSeconds / Math.max(1, b.targetSeconds)) * 100));
    const barX = px + 440;
    const barY = y + 50;
    const barW = pw - 462;
    drawRoundedRect(ctx, barX, barY, barW, 16, 8);
    ctx.fillStyle = "rgba(15, 12, 28, 0.8)";
    ctx.fill();
    const fillW = Math.max(pct > 0 ? 16 : 0, Math.round((barW * pct) / 100));
    if (fillW > 0) {
      drawRoundedRect(ctx, barX, barY, fillW, 16, 8);
      ctx.fillStyle = b.isRunning ? "#4ade80" : "#facc15";
      ctx.fill();
    }

    y += 104;
  }

  // 6. Bottom Productivity Summary Bar
  drawRoundedRect(ctx, px, y, pw, summaryH, 18);
  ctx.fillStyle = "rgba(42, 33, 72, 0.9)";
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = "rgba(167, 139, 250, 0.42)";
  ctx.stroke();

  const summaryItems = [
    `⏱️ Focus: ${formatSec(data.todayFocusSeconds)}`,
    `✅ ${data.completedCount} / ${data.totalCount} done`,
    `📋 ${data.remainingCount} remaining`,
    `🔥 ${data.currentStreak}d streak`
  ];
  const sColW = pw / 4;
  ctx.font = "bold 20px sans-serif";
  summaryItems.forEach((item, i) => {
    const sx = px + i * sColW;
    if (i > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(167, 139, 250, 0.25)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, y + 18);
      ctx.lineTo(sx, y + summaryH - 18);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = i === 1 ? "#86efac" : i === 3 ? "#fde68a" : "#f8fafc";
    const tw = ctx.measureText(item).width;
    ctx.fillText(item, sx + (sColW - tw) / 2, y + 44);
  });

  return canvas.toBuffer("image/png");
}
