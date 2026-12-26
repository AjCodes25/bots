import { Client, Events, type Message } from "discord.js";
import { processMessageForSpam, processThreadForSpam } from "../modules/antispam/antiSpamService.js";
import { enforceTemplateOnMessage } from "../bots/ivy/modules/templateEnforcer.js";
import { handleIvyMentionReport } from "../bots/ivy/modules/reportService.js";
import { handleIvyGeneralChat } from "../bots/ivy/modules/chatAndIcebreakerService.js";
import { handleListedSitesBumpMessage } from "../bots/ivy/modules/bumpReminderService.js";

const HIGH_COMPLETION_REACTIONS = ["👏", "♥️", "✅"];
const LEADERBOARD_REACTIONS = ["🏆", "👏", "♥️", "✅"];
const WEEKLY_GOALS_REACTIONS = ["♥️", "💯"];
const ACHIEVEMENT_REACTIONS = ["🎉", "🥳", "👏", "🔥", "✨", "🌟", "♥️"];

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

      // 0a. Handle "@Ivy guideme" / "@Ivy guide me" in any channel
      if (
        message.guild &&
        !message.author.bot &&
        message.client.user &&
        message.mentions.has(message.client.user.id) &&
        /\bguide\s*me\b/i.test(message.content)
      ) {
        await message.reply({
          content: `<@${message.author.id}> Go through <#1580932264437612554> — you might find it helpful.`,
          allowedMentions: { users: [message.author.id] }
        }).catch(() => null);
        return;
      }

      // 0. Handle @Ivy @user reports
      if (await handleIvyMentionReport(message)) return;

      // 1. Anti-spam & anti-promotion inspection (runs before #general chat & template checks)
      const violatedSpam = await processMessageForSpam(message);
      if (violatedSpam) return;

      // 2. Handle #general casual chat
      if (await handleIvyGeneralChat(message)) return;

      // 3. Check template enforcement in designated channels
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
        } else if (message.channel.id === "1585665515483828356" || chName.includes("achievements")) {
          await message.react(pickRandom(ACHIEVEMENT_REACTIONS)).catch(() => null);
        } else if (message.channel.id === "1586031290531193054") {
          await message.react("🫂").catch(() => null);
        } else if (message.channel.id === "1586245272986718368") {
          await message.react("✅").catch(() => null);
        }
      }
    } catch (error) {
      console.error("Error processing message:", error);
    }
  });

  // Also inspect edited messages so spammers cannot bypass filters by editing links in later
  client.on(Events.MessageUpdate, async (_oldMessage, newMessage) => {
    try {
      const fullMessage = newMessage.partial
        ? await newMessage.fetch().catch(() => null)
        : newMessage;
      if (!fullMessage) return;
      await processMessageForSpam(fullMessage, { isEdit: true });
    } catch (error) {
      console.error("Error processing edited message:", error);
    }
  });

  // Inspect newly created thread titles for invites/promotion
  client.on(Events.ThreadCreate, async thread => {
    try {
      await processThreadForSpam(thread);
    } catch (error) {
      console.error("Error processing thread creation:", error);
    }
  });
}

