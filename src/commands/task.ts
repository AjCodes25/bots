import {
  SlashCommandBuilder,
  MessageFlags,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserTasks } from "../modules/tasks/taskService.js";
import {
  buildEnzoDashboard,
  upsertPublicTaskBoard,
  buildTaskManageCard,
  draftTaskSessions
} from "../ui/dashboards/enzoDashboard.js";
import { createTaskAddModal } from "../ui/modals/allModals.js";

export const taskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("task")
    .setDescription("Manage tasks — pick an action or press Enter for your task board")
    .addStringOption(opt =>
      opt
        .setName("action")
        .setDescription("Choose what to do")
        .addChoices(
          { name: "➕ Add Tasks", value: "add" },
          { name: "✏️ Edit / Delete Tasks", value: "edit" },
          { name: "📋 Today's Tasks Menu", value: "menu" },
          { name: "✖️ Cancel Draft", value: "cancel" }
        )
        .setRequired(true)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const action = interaction.options.getString("action") ?? "menu";

    if (action === "cancel") {
      const hadDraft = draftTaskSessions.delete(userId);
      await interaction.reply({
        content: hadDraft
          ? "✖️ Cancelled your current Add Tasks draft."
          : "⚪ You don't have an active Add Tasks draft to cancel.",
        ephemeral: true
      });
      return;
    }

    if (action === "add") {
      await interaction.showModal(createTaskAddModal("Medium"));
      return;
    }

    if (action === "edit") {
      const pendingTasks = await getUserTasks(userId, "PENDING");
      if (pendingTasks.length === 0) {
        await interaction.reply({
          content: "⚠️ You have no pending tasks to edit or delete. Use `/task action:➕ Add Tasks` or `/add` to create one!",
          ephemeral: true
        });
        return;
      }

      const { content, components } = buildTaskManageCard(pendingTasks);
      await interaction.reply({
        content,
        components,
        ephemeral: true
      });
      return;
    }

    // Default / menu
    if (interaction.channel?.isSendable()) {
      await interaction.deferReply({ ephemeral: true });
      await upsertPublicTaskBoard(
        interaction.channel,
        userId,
        interaction.user.username,
        interaction.client.user?.id
      );
      await interaction.editReply({ content: "✅ Your task board has been updated in this channel!" });
      return;
    }

    await interaction.deferReply();
    const { components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({
      components,
      files,
      flags: MessageFlags.IsComponentsV2
    });
  }
};
