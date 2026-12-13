import fs from "fs";
import path from "path";
import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  AttachmentBuilder,
  type Client,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getTodayNightCheckinTasks } from "./checkinService.js";
import { renderProgressBar } from "../../utils/theme.js";
import { prisma } from "../../database/prisma.js";

const COZY_PURPLE = 0x8B5CF6;
const lastSentDateByGuild = new Map<string, string>();
const lastSentDmByUser = new Map<string, string>();

function getLocalDateParts(now: Date, tz: string): { hour: number; minute: number; dateKey: string } {
  try {
    const local = new Date(now.toLocaleString("en-US", { timeZone: tz }));
    const y = local.getFullYear();
    const m = String(local.getMonth() + 1).padStart(2, "0");
    const d = String(local.getDate()).padStart(2, "0");
    return { hour: local.getHours(), minute: local.getMinutes(), dateKey: `${y}-${m}-${d}` };
  } catch {
    const fallback = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const y = fallback.getFullYear();
    const m = String(fallback.getMonth() + 1).padStart(2, "0");
    const d = String(fallback.getDate()).padStart(2, "0");
    return { hour: fallback.getHours(), minute: fallback.getMinutes(), dateKey: `${y}-${m}-${d}` };
  }
}

export function buildNightCheckinAnnouncement(): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setTitle("🌙 Night Check-In is here!")
    .setDescription(
      "Review your day, update your tasks, and see what you accomplished.\n\n" +
      "*Your check-in and summary are completely private to you.*"
    )
    .setFooter({ text: "Click below to start your personal Night Check-In ✨" });

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:enzo:night_checkin_start")
      .setLabel("Start Night Check-In")
      .setEmoji("🌙")
      .setStyle(ButtonStyle.Primary)
  );

  return { embed, components: [row] };
}

export async function buildPersonalNightCheckinCard(
  userId: string,
  username: string
): Promise<{
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
  files: AttachmentBuilder[];
}> {
  const tasks = await getTodayNightCheckinTasks(userId);
  const todayStr = new Date().toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });

  const nightCatPath = path.join(process.cwd(), "assets", "images", "enzo_night_cat.png");
  const files: AttachmentBuilder[] = [];
  const hasNightCat = fs.existsSync(nightCatPath);
  if (hasNightCat) {
    files.push(new AttachmentBuilder(nightCatPath, { name: "enzo_night_cat.png" }));
  }

  const taskLines = tasks.length > 0
    ? tasks.slice(0, 15).map(t =>
        t.status === "COMPLETED"
          ? `✅ ~~${t.title}~~`
          : `☐ **${t.title}**`
      ).join("\n")
    : "*No tasks for today. You can still submit your check-in!*";

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: `${username} • ${todayStr}` })
    .setTitle("🌙 Night Check-In")
    .setDescription(
      `How was your day? Let's see what you completed!\n\n` +
      `**📅 Your Day's Goals**\n${taskLines}`
    )
    .setFooter({ text: "ℹ️ Don't worry, you can always update later!" });

  if (hasNightCat) {
    embed.setThumbnail("attachment://enzo_night_cat.png");
  }

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  if (tasks.length > 0) {
    const toggleMenu = new StringSelectMenuBuilder()
      .setCustomId(`menu:enzo:night_toggle:${userId}`)
      .setPlaceholder("✏️ Toggle tasks (mark completed or incomplete)...")
      .setMinValues(1)
      .setMaxValues(Math.min(tasks.length, 25))
      .addOptions(
        tasks.slice(0, 25).map(t =>
          new StringSelectMenuOptionBuilder()
            .setLabel(t.title.slice(0, 80))
            .setDescription(t.status === "COMPLETED" ? "Currently: Completed (select to undo)" : "Currently: Incomplete (select to complete)")
            .setValue(t.id.toString())
            .setEmoji(t.status === "COMPLETED" ? "✅" : "⬜")
        )
      );
    components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(toggleMenu));
  }

  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_all_done:${userId}`)
      .setLabel("All Done ✨")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(tasks.every(t => t.status === "COMPLETED")),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_submit:${userId}`)
      .setLabel("Submit Check-In")
      .setEmoji("✔️")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_skip:${userId}`)
      .setLabel("Skip")
      .setEmoji("⏭️")
      .setStyle(ButtonStyle.Secondary)
  );
  components.push(actionRow);

  return { embed, components, files };
}

export async function buildNightCheckinSummaryCard(
  userId: string,
  username: string
): Promise<{
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}> {
  const tasks = await getTodayNightCheckinTasks(userId);
  const completed = tasks.filter(t => t.status === "COMPLETED");
  const incomplete = tasks.filter(t => t.status !== "COMPLETED");
  const total = tasks.length;
  const pct = total > 0 ? Math.round((completed.length / total) * 100) : 100;
  const bar = renderProgressBar(completed.length, Math.max(1, total));

  const completedText = completed.length > 0
    ? completed.slice(0, 12).map(t => `• ${t.title}`).join("\n")
    : "*None*";
  const incompleteText = incomplete.length > 0
    ? incomplete.slice(0, 12).map(t => `• ${t.title}`).join("\n")
    : "*None — all done!* 🎉";

  const embed = new EmbedBuilder()
    .setColor(COZY_PURPLE)
    .setAuthor({ name: username })
    .setTitle("🌙 Night Check-In Summary")
    .setDescription(
      `**✅ Completed Tasks:**\n${completedText}\n\n` +
      `**❌ Incomplete Tasks:**\n${incompleteText}\n\n` +
      `📊 **${completed.length} / ${total}** (**${pct}%**) • ${bar}\n` +
      `*Good night! Rest well and come back stronger tomorrow. 🌙*`
    );

  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:night_update:${userId}`)
      .setLabel("Update Check-In")
      .setEmoji("✏️")
      .setStyle(ButtonStyle.Secondary)
  );

  return { embed, components: [row] };
}

async function sendNightCheckinDMs(client: Client, dateFilter?: (tz: string) => boolean): Promise<void> {
  const defaultTz = process.env.BOT_TIMEZONE ?? "Asia/Kolkata";
  const profiles = await prisma.userProfile.findMany({
    select: { userId: true, timezone: true }
  });
  const taskUsers = await prisma.task.findMany({
    distinct: ["userId"],
    select: { userId: true }
  });

  const userTzMap = new Map<string, string>();
  for (const tu of taskUsers) userTzMap.set(tu.userId, defaultTz);
  for (const p of profiles) {
    if (userTzMap.has(p.userId)) {
      userTzMap.set(p.userId, p.timezone || defaultTz);
    }
  }

  const now = new Date();
  for (const [uid, tz] of userTzMap.entries()) {
    const local = getLocalDateParts(now, tz);
    if (dateFilter && !dateFilter(tz)) continue;
    if (lastSentDmByUser.get(uid) === local.dateKey) continue;

    const tasks = await getTodayNightCheckinTasks(uid);
    if (tasks.length === 0) continue;

    lastSentDmByUser.set(uid, local.dateKey);
    const user = await client.users.fetch(uid).catch(() => null);
    if (!user || user.bot) continue;

    const { embed, components } = await buildNightCheckinSummaryCard(uid, user.username);
    await user.send({
      content: "🌙 **Your Night Check-In is here!** Click **✏️ Update Check-In** below to update your tasks and post your summary.",
      embeds: [embed],
      components
    }).catch(() => null);
  }
}

export function initNightCheckinScheduler(client: Client): void {
  const targetHour = parseInt(process.env.NIGHT_CHECKIN_HOUR ?? "22", 10);
  const targetMinute = parseInt(process.env.NIGHT_CHECKIN_MINUTE ?? "0", 10);
  const DEMO_DATE = "2026-12-13";
  const defaultTz = process.env.BOT_TIMEZONE ?? "Asia/Kolkata";
  const bootIst = getLocalDateParts(new Date(), defaultTz);

  // One-time 2-minute demo today (2026-12-13)
  if (bootIst.dateKey === DEMO_DATE) {
    setTimeout(async () => {
      try {
        console.log("🌙 Running 2-minute Night Check-In DM demo...");
        await sendNightCheckinDMs(client);
      } catch (err) {
        console.error("Failed during 2-minute Night Check-In demo:", err);
      }
    }, 2 * 60_000);
  }

  // Daily 10:00 PM private DM per user (from tomorrow onward, skipping today's 22:00 window so the 2-min demo fires first)
  setInterval(async () => {
    try {
      const now = new Date();
      await sendNightCheckinDMs(client, tz => {
        const local = getLocalDateParts(now, tz);
        if (local.dateKey === DEMO_DATE) return false;
        return local.hour > targetHour || (local.hour === targetHour && local.minute >= targetMinute);
      });
    } catch (err) {
      console.error("Failed during per-user Night Check-In DM dispatch:", err);
    }
  }, 30_000);

  console.log(`🌙 Night Check-In Scheduler initialized (${String(targetHour).padStart(2, "0")}:${String(targetMinute).padStart(2, "0")}).`);
}
