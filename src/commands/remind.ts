import {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserReminders } from "../modules/reminders/reminderService.js";

export function createReminderModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:enzo:remind_create")
    .setTitle("⏰ Set Reminder");

  const timeInput = new TextInputBuilder()
    .setCustomId("remind_time")
    .setLabel("When? (e.g. 10m, 2h, 1d, 1h30m)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("10m")
    .setRequired(true)
    .setMaxLength(30);

  const msgInput = new TextInputBuilder()
    .setCustomId("remind_message")
    .setLabel("What should I remind you about?")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Review notes / drink water / submit assignment")
    .setRequired(true)
    .setMaxLength(500);

  const repeatInput = new TextInputBuilder()
    .setCustomId("remind_repeat")
    .setLabel("Repeat? (optional: hourly, daily, weekly)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Leave blank for one-time")
    .setRequired(false)
    .setMaxLength(16);

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(timeInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(msgInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(repeatInput)
  );

  return modal;
}

export async function buildRemindHubPayload(userId: string, username: string) {
  const reminders = await getUserReminders(userId);

  const listText =
    reminders.length > 0
      ? reminders
          .slice(0, 10)
          .map(r => {
            const unix = Math.floor(r.remindAt.getTime() / 1000);
            const rec = r.isRecurring && r.repeatInterval ? ` • 🔁 ${r.repeatInterval}` : "";
            return `> 🔔 **#${r.id}: ${r.message}**\n> ↳ <t:${unix}:F> (<t:${unix}:R>)${rec}`;
          })
          .join("\n") +
        (reminders.length > 10 ? `\n\n*+${reminders.length - 10} more active reminders*` : "")
      : "> *No active reminders yet. Click **➕ Set Reminder** below!*";

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:remind_open_modal:${userId}`)
      .setLabel("Set Reminder")
      .setEmoji("➕")
      .setStyle(ButtonStyle.Primary)
  );

  if (reminders.length > 0) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`btn:enzo:remind_cancel_picker:${userId}`)
        .setLabel("Cancel Reminder")
        .setEmoji("🗑️")
        .setStyle(ButtonStyle.Danger)
    );
  }

  row.addComponents(
    new ButtonBuilder()
      .setCustomId(`btn:enzo:remind_refresh:${userId}`)
      .setLabel("Refresh")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary)
  );

  const container = new ContainerBuilder()
    .setAccentColor(0x8B5CF6)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ⏰ Reminders • ${username}`))
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(listText))
    .addSeparatorComponents(
      new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
    )
    .addActionRowComponents(row);

  return { components: [container] };
}

export const remindCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("reminder")
    .setDescription("Open your interactive reminders window"),

  async execute(interaction: ChatInputCommandInteraction) {
    const payload = await buildRemindHubPayload(interaction.user.id, interaction.user.username);
    await interaction.reply({
      ...payload,
      flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral]
    });
  }
};
