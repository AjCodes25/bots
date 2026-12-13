import { Client, Events } from "discord.js";
import { processMessageForSpam } from "../modules/antispam/antiSpamService.js";
import { enforceTemplateOnMessage } from "../bots/ivy/modules/templateEnforcer.js";
import { handleIvyDirectMessage, handleIvyMentionReport } from "../bots/ivy/modules/reportService.js";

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
          await message.react("🌙").catch(() => null);
        } else if (chName.includes("leaderboard")) {
          await message.react("🏆").catch(() => null);
        }
      }

      // 0. Handle Ivy DM complaints/feedback & @Ivy @user reports
      if (await handleIvyDirectMessage(message)) return;
      if (await handleIvyMentionReport(message)) return;

      // 1. Check template enforcement in designated channels
      const violatedTemplate = await enforceTemplateOnMessage(message);
      if (violatedTemplate) return;

      // 2. Anti-spam inspection
      await processMessageForSpam(message);
    } catch (error) {
      console.error("Error processing message:", error);
    }
  });
}

