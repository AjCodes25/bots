import {
  type Client,
  type TextChannel,
  EmbedBuilder
} from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { TEMPLATES } from "./instructionTemplates.js";
import { THEME } from "../../../utils/theme.js";

export async function publishOrUpdateInstruction(params: {
  client: Client;
  guildId: string;
  channelId: string;
  templateType: "RULES" | "WELCOME" | "INTRODUCTIONS" | "GENERAL" | "WEEKLY_GOALS" | "TWELVE_WEEK_YEAR" | "CUSTOM";
  customText?: string;
}): Promise<{ success: boolean; messageId?: string; isEdit?: boolean; error?: string }> {
  try {
    const channel = await params.client.channels.fetch(params.channelId) as TextChannel | null;
    if (!channel || !channel.isTextBased()) {
      return { success: false, error: "Channel not found or is not a text channel." };
    }

    const instructionText =
      params.templateType === "CUSTOM"
        ? (params.customText || "Custom Channel Instructions")
        : (TEMPLATES[params.templateType] || params.customText || "");

    const existingRecord = await prisma.channelInstruction.findUnique({
      where: { channelId: params.channelId }
    });

    const embed = new EmbedBuilder()
      .setColor(THEME.PRIMARY)
      .setTitle(`📌 Instructions • #${channel.name}`)
      .setDescription(instructionText)
      .setFooter({ text: "Outliers Community Guidelines • Ivy Community Bot" })
      .setTimestamp();

    if (existingRecord && existingRecord.pinnedMessageId) {
      try {
        // Fetch and edit existing pinned message
        const existingMessage = await channel.messages.fetch(existingRecord.pinnedMessageId);
        if (existingMessage) {
          await existingMessage.edit({ embeds: [embed] });

          await prisma.channelInstruction.update({
            where: { channelId: params.channelId },
            data: {
              instructionText,
              templateType: params.templateType,
              channelName: channel.name
            }
          });

          return { success: true, messageId: existingMessage.id, isEdit: true };
        }
      } catch {
        // Message might have been manually deleted from Discord, fall through to create new one
      }
    }

    // Post new message and pin it
    const sentMessage = await channel.send({ embeds: [embed] });
    await sentMessage.pin().catch(console.error);

    await prisma.channelInstruction.upsert({
      where: { channelId: params.channelId },
      create: {
        guildId: params.guildId,
        channelId: params.channelId,
        channelName: channel.name,
        templateType: params.templateType,
        instructionText,
        pinnedMessageId: sentMessage.id
      },
      update: {
        channelName: channel.name,
        templateType: params.templateType,
        instructionText,
        pinnedMessageId: sentMessage.id
      }
    });

    return { success: true, messageId: sentMessage.id, isEdit: false };
  } catch (error: any) {
    console.error("Failed to post or update channel instruction:", error);
    return { success: false, error: error.message || "Failed to publish instruction." };
  }
}
