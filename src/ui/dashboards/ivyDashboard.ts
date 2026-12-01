import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  RoleSelectMenuBuilder,
  type MessageActionRowComponentBuilder
} from "discord.js";
import { getGuildSettings } from "../../services/guildService.js";
import { THEME } from "../../utils/theme.js";

export async function buildIvyDashboard(
  guildId: string,
  guildName: string
): Promise<{ embed: EmbedBuilder; components: ActionRowBuilder<MessageActionRowComponentBuilder>[] }> {
  const settings = await getGuildSettings(guildId);

  const embed = new EmbedBuilder()
    .setColor(THEME.PRIMARY)
    .setTitle("🛡️ Ivy Community & Moderation Control Center")
    .setDescription(
      `>>> Welcome to **${guildName}**'s community operations hub.\n` +
      `Configure automated welcomes, channel rules, staff moderation, and announcements using the interactive menus and pop-up dialogs below.`
    )
    .addFields(
      {
        name: "👋 Welcome System",
        value: settings.welcomeEnabled ? "🟢 `Enabled`" : "🔴 `Disabled`",
        inline: true
      },
      {
        name: "📌 Welcome Channel",
        value: settings.welcomeChannel ? `<#${settings.welcomeChannel}>` : "`Not configured`",
        inline: true
      },
      {
        name: "🎭 Auto-Role",
        value: settings.welcomeRoleId ? `<@&${settings.welcomeRoleId}>` : "`None`",
        inline: true
      },
      {
        name: "🛡️ Automated Anti-Spam",
        value: settings.antiSpamEnabled ? "🟢 `Active`" : "🔴 `Disabled`",
        inline: true
      },
      {
        name: "⏳ Max Duplicate Msgs",
        value: `\`${settings.maxDuplicates}\` messages`,
        inline: true
      },
      {
        name: "⚡ Moderation Action",
        value: `\`${settings.spamAction.toUpperCase()}\` (${settings.timeoutDurationMinutes}m)`,
        inline: true
      }
    )
    .setFooter({ text: "Ivy • Community Standards, Welcomes & Channel Instructions" })
    .setTimestamp();

  const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

  // 1. Navigation / Section Select Menu
  const sectionMenu = new StringSelectMenuBuilder()
    .setCustomId("menu:ivy:section_select")
    .setPlaceholder("🧭 Select a Community Feature to Configure...")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Welcome Channel & Auto-Role Setup")
        .setDescription("Select welcome channel, member role, or customize greeting")
        .setValue("section_welcome")
        .setEmoji("👋"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Channel Instructions & Templates")
        .setDescription("Publish or edit pinned rules, introductions, and goals")
        .setValue("section_instructions")
        .setEmoji("📜"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Staff Moderation & Rules")
        .setDescription("Warn, timeout, kick, ban, or inspect logs")
        .setValue("section_moderation")
        .setEmoji("🛡️"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Server Announcements")
        .setDescription("Compose and publish an official Outliers announcement")
        .setValue("section_announcements")
        .setEmoji("📢"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Member Birthday Registration")
        .setDescription("Register your birth month and day")
        .setValue("section_birthday")
        .setEmoji("🎂")
    );

  components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(sectionMenu));

  // 2. Primary Action Buttons
  const actionRow = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("btn:ivy:welcome_modal")
      .setLabel("✏️ Edit Welcome Text")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("btn:ivy:welcome_test")
      .setLabel("🧪 Preview Welcome Embed")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("btn:ivy:welcome_toggle")
      .setLabel(settings.welcomeEnabled ? "🔴 Disable Welcome" : "🟢 Enable Welcome")
      .setStyle(settings.welcomeEnabled ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("btn:ivy:announcement_modal")
      .setLabel("📢 New Announcement")
      .setStyle(ButtonStyle.Success)
  );

  components.push(actionRow);

  // 3. Quick Channel / Role Setters
  const channelPicker = new ChannelSelectMenuBuilder()
    .setCustomId("menu:ivy:welcome_channel_pick")
    .setPlaceholder("📍 Select Welcome Channel (One-Click Setup)...")
    .addChannelTypes(ChannelType.GuildText);

  const rolePicker = new RoleSelectMenuBuilder()
    .setCustomId("menu:ivy:welcome_role_pick")
    .setPlaceholder("🎭 Select Default Member Auto-Role (One-Click Setup)...");

  components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(channelPicker));
  components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(rolePicker));

  return { embed, components };
}

export function buildWelcomeRolePickerRow(): ActionRowBuilder<MessageActionRowComponentBuilder> {
  const rolePicker = new RoleSelectMenuBuilder()
    .setCustomId("menu:ivy:welcome_role_pick")
    .setPlaceholder("🎭 Select Default Member Auto-Role...");

  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(rolePicker);
}
