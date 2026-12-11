import { Client, Events } from "discord.js";
import { processMessageForSpam } from "../modules/antispam/antiSpamService.js";
import { enforceTemplateOnMessage } from "../bots/ivy/modules/templateEnforcer.js";
import { handleIvyDirectMessage, handleIvyMentionReport } from "../bots/ivy/modules/reportService.js";

export function registerMessageCreateEvent(client: Client) {
  client.on(Events.MessageCreate, async message => {
    try {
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

