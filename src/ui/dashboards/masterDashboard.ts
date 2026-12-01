import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { THEME } from "../../utils/theme.js";

export function buildMasterDashboard(): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<MessageActionRowComponentBuilder>[];
} {
  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("🧭 Outliers Master Operations Menu")
    .setDescription(
      `>>> Welcome to the **Outliers Ecosystem Hub**.\n` +
      `Instead of memorizing long slash commands, navigate through interactive menus and pop-up windows below!`
    )
    .addFields(
      {
        name: "⚡ Bot 01 — Enzo (Productivity)",
        value: "• Personal To-Do Lists with Checkbox Toggles\n• Task Timers & Accuracy Tracking\n• Pomodoro Focus Sessions (25/5 & 50/10)\n• Guided Night Check-Ins & Streaks",
        inline: false
      },
      {
        name: "🛡️ Bot 02 — Ivy (Community & Moderation)",
        value: "• Automated Welcome & Member Auto-Roles\n• Channel Instruction Templates & Pinning\n• Anti-Spam Detection & Staff Moderation\n• Community Announcements & Birthdays",
        inline: false
      },
      {
        name: "🎶 Bot 03 — Jax (Focus & Ambience)",
        value: "• 10 Curated Focus & Study Genres\n• Voice Channel Ambience Playback\n• Volume Controls, Looping & Auto-Disconnect",
        inline: false
      }
    )
    .setFooter({ text: "Outliers Community Ecosystem • Choose a department to begin" })
    .setTimestamp();

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId("menu:master:bot_select")
    .setPlaceholder("🧭 Select a Bot or Department to Open...")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Enzo — Productivity, Tasks & Timers")
        .setDescription("Manage personal to-dos, start focus timers, and check-in")
        .setValue("open_enzo")
        .setEmoji("⚡"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Ivy — Moderation, Welcomes & Rules")
        .setDescription("Configure welcome channel, post rules, and moderate members")
        .setValue("open_ivy")
        .setEmoji("🛡️"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Jax — Focus & Ambience Music Station")
        .setDescription("Stream lofi beats, rain sounds, cafe ambience to your voice call")
        .setValue("open_jax")
        .setEmoji("🎶")
    );

  const buttonRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:jump:enzo")
      .setLabel("⚡ Enzo (Productivity)")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("btn:jump:ivy")
      .setLabel("🛡️ Ivy (Community)")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("btn:jump:jax")
      .setLabel("🎶 Jax (Music)")
      .setStyle(ButtonStyle.Primary)
  );

  return {
    embed,
    components: [
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(selectMenu),
      buttonRow
    ]
  };
}
