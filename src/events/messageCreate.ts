import { Client, Events, type Message } from "discord.js";
import { processMessageForSpam } from "../modules/antispam/antiSpamService.js";
import { enforceTemplateOnMessage } from "../bots/ivy/modules/templateEnforcer.js";
import { handleIvyDirectMessage, handleIvyMentionReport } from "../bots/ivy/modules/reportService.js";
import { handleIvyGeneralChat } from "../bots/ivy/modules/chatAndIcebreakerService.js";
import { handleListedSitesBumpMessage } from "../bots/ivy/modules/bumpReminderService.js";

const HIGH_COMPLETION_REACTIONS = ["👏", "♥️", "✅"];
const LEADERBOARD_REACTIONS = ["🏆", "👏", "♥️", "✅"];
const WEEKLY_GOALS_REACTIONS = ["♥️", "💯"];

function pickRandom(emojis: string[]): string {
  return emojis[Math.floor(Math.random() * emojis.length)]!;
}

function getNightCheckinReaction(message: Message): string {
  const parts: string[] = [message.content ?? ""];
  for (const embed of message.embeds) {
    if (embed.title) parts.push(embed.title);
    if (embed.description) parts.push(embed.description);
    for (const field of embed.fields) {
      parts.push(field.name, field.value);
    }
  }
  const combined = parts.join("\n");

  const pctMatch = combined.match(/\b(\d{1,3})\s*%/);
  if (pctMatch) {
    const pct = parseInt(pctMatch[1]!, 10);
    return pct >= 80 ? pickRandom(HIGH_COMPLETION_REACTIONS) : "👍";
  }

  return "🌙";
}

export function registerMessageCreateEvent(client: Client) {
  client.on(Events.MessageCreate, async message => {
    try {
      // React to public messages in #night-check-in and #leaderboard (including Enzo's public summaries/leaderboards)
      if (
        message.guild &&
        message.author.id !== message.client.user?.id &&
        "name" in message.channel &&
        typeof message.channel.name === "string"
      ) {
        const chName = message.channel.name.toLowerCase();
        if (chName.includes("night-check-in")) {
          await message.react(getNightCheckinReaction(message)).catch(() => null);
        } else if (chName.includes("leaderboard")) {
          await message.react(pickRandom(LEADERBOARD_REACTIONS)).catch(() => null);
        }
      }

      // Track DISBOARD & A.I /bump messages in #listed-sites for bump reminders
      await handleListedSitesBumpMessage(message);

      // 0. Handle Ivy DM complaints/feedback, @Ivy @user reports, and #general chat
      if (await handleIvyDirectMessage(message)) return;
      if (await handleIvyMentionReport(message)) return;
      if (await handleIvyGeneralChat(message)) return;

      // 1. Check template enforcement in designated channels
      const violatedTemplate = await enforceTemplateOnMessage(message);
      if (violatedTemplate) return;

      // React with ♥️ and 💯 in #weekly-goals, and ♥️ in #introductions
      if (
        message.guild &&
        message.author.id !== message.client.user?.id &&
        "name" in message.channel &&
        typeof message.channel.name === "string"
      ) {
        const chName = message.channel.name.toLowerCase();
        if (chName.includes("weekly-goals")) {
          for (const emoji of WEEKLY_GOALS_REACTIONS) {
            await message.react(emoji).catch(() => null);
          }
        } else if (chName.includes("introductions")) {
          await message.react("♥️").catch(() => null);
        }
      }

      // 2. Anti-spam inspection
      await processMessageForSpam(message);
    } catch (error) {
      console.error("Error processing message:", error);
    }
  });
}

