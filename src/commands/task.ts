import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction
} from "discord.js";
import type { BotCommand } from "../types/command.js";
import { getUserTasks } from "../modules/tasks/taskService.js";
import {
  buildEnzoDashboard,
  buildTaskManageCard,
  draftTaskSessions
} from "../ui/dashboards/enzoDashboard.js";
import { createTaskAddModal } from "../ui/modals/allModals.js";

export const taskCommand: BotCommand = {
  data: new SlashCommandBuilder()
    .setName("task")
    .setDescription("Manage tasks — pick an option above or press Enter for your task board")
    .addBooleanOption(opt =>
      opt
        .setName("add")
        .setDescription("Open the Add Tasks popup")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("edit")
        .setDescription("Edit or delete your pending tasks")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("menu")
        .setDescription("Open your Today's Tasks board")
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt
        .setName("cancel")
        .setDescription("Cancel your current Add Tasks draft")
        .setRequired(false)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    const userId = interaction.user.id;
    const wantAdd = interaction.options.getBoolean("add");
    const wantEdit = interaction.options.getBoolean("edit");
    const wantCancel = interaction.options.getBoolean("cancel");

    if (wantCancel) {
      const hadDraft = draftTaskSessions.delete(userId);
      await interaction.reply({
        content: hadDraft
          ? "✖️ Cancelled your current Add Tasks draft."
          : "⚪ You don't have an active Add Tasks draft to cancel.",
        ephemeral: true
      });
      return;
    }

    if (wantAdd) {
      await interaction.showModal(createTaskAddModal("Medium"));
      return;
    }

    if (wantEdit) {
      const pendingTasks = await getUserTasks(userId, "PENDING");
      if (pendingTasks.length === 0) {
        await interaction.reply({
          content: "⚠️ You have no pending tasks to edit or delete. Use `/task add:True` or `/add` to create one!",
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

    // Default (or menu:True): open Today's Tasks board
    await interaction.deferReply();
    const { embed, components, files } = await buildEnzoDashboard(userId, interaction.user.username);
    await interaction.editReply({
      embeds: [embed],
      components,
      files
    });
  }
};
