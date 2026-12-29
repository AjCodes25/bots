import {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  type ModalActionRowComponentBuilder
} from "discord.js";
import type { Task } from "../../generated/prisma/client.js";
import { formatDeadlineForInput } from "../../modules/tasks/taskService.js";

// ==========================================
// 1. ENZO (PRODUCTIVITY & FOCUS) MODALS
// ==========================================

export function createTaskAddModal(priority: string = "Medium", append: boolean = false): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:task_add:${priority}${append ? ":append" : ""}`)
    .setTitle(append ? "➕ Add More Tasks" : "➕ Add Tasks");

  const makeTaskInput = (num: number, placeholder: string, required: boolean) =>
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(
      new TextInputBuilder()
        .setCustomId(`task_${num}`)
        .setLabel(`Task ${num}`)
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(placeholder)
        .setRequired(required)
        .setMaxLength(100)
    );

  modal.addComponents(
    makeTaskInput(1, "e.g. Study DSA", true),
    makeTaskInput(2, "e.g. Gym", false),
    makeTaskInput(3, "e.g. Read 20 pages", false),
    makeTaskInput(4, "e.g. Practice coding", false),
    makeTaskInput(5, "e.g. Review notes", false)
  );

  return modal;
}

export function createDraftCustomTimerModal(index: number): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:draft_custom_timer:${index}`)
    .setTitle(`⏱️ Custom Timer (Task #${index + 1})`);

  const timerInput = new TextInputBuilder()
    .setCustomId("custom_timer")
    .setLabel("Duration (e.g. 20m, 1h 15m, 90)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 40m or 1h 15m")
    .setRequired(true)
    .setMaxLength(20);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(timerInput)
  );

  return modal;
}

export function createDraftCustomDateModal(index: number): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:draft_custom_date:${index}`)
    .setTitle(`📅 Custom Date (Task #${index + 1})`);

  const dateInput = new TextInputBuilder()
    .setCustomId("custom_date")
    .setLabel("Date / Deadline (e.g. 2026-12-15, 5d)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 2026-12-15, 2026-12-15 18:00, or 5d")
    .setRequired(true)
    .setMaxLength(30);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(dateInput)
  );

  return modal;
}

export function createDraftRenameModal(index: number, currentTitle: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:draft_rename:${index}`)
    .setTitle(`✏️ Edit Task #${index + 1} Name`);

  const titleInput = new TextInputBuilder()
    .setCustomId("draft_new_title")
    .setLabel("Task Name")
    .setStyle(TextInputStyle.Short)
    .setValue(currentTitle.slice(0, 100))
    .setRequired(true)
    .setMaxLength(100);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(titleInput)
  );

  return modal;
}

export function createDraftTaskEditModal(
  index: number,
  task: { title: string; estimatedMinutes: number | null; deadlineLabel: string; priority: string }
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:draft_edit_task:${index}`)
    .setTitle(`✏️ Customize Task #${index + 1}`);

  const titleInput = new TextInputBuilder()
    .setCustomId("draft_title")
    .setLabel("Task Title")
    .setStyle(TextInputStyle.Short)
    .setValue(task.title.slice(0, 100))
    .setRequired(true)
    .setMaxLength(100);

  const durationInput = new TextInputBuilder()
    .setCustomId("draft_duration")
    .setLabel("Time (e.g. 30m, 45m, 1h)")
    .setStyle(TextInputStyle.Short)
    .setValue(task.estimatedMinutes ? `${task.estimatedMinutes}m` : "")
    .setPlaceholder("e.g. 30m or 1h")
    .setRequired(false)
    .setMaxLength(20);

  const deadlineInput = new TextInputBuilder()
    .setCustomId("draft_deadline")
    .setLabel("Deadline (e.g. today, tomorrow, 2d)")
    .setStyle(TextInputStyle.Short)
    .setValue(task.deadlineLabel === "Today" ? "" : task.deadlineLabel)
    .setPlaceholder("today, tomorrow, 2d, or today 8pm")
    .setRequired(false)
    .setMaxLength(30);

  const priorityInput = new TextInputBuilder()
    .setCustomId("draft_priority")
    .setLabel("Priority (High, Medium, Low)")
    .setStyle(TextInputStyle.Short)
    .setValue(task.priority)
    .setPlaceholder("High, Medium, or Low")
    .setRequired(false)
    .setMaxLength(15);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(titleInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(durationInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(deadlineInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(priorityInput)
  );

  return modal;
}

export function createTaskEditModal(task: Task, timeZone: string = "Asia/Kolkata"): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:enzo:task_edit:${task.id}`)
    .setTitle(`✏️ Edit Task #${task.id}`);

  const titleInput = new TextInputBuilder()
    .setCustomId("edit_task_title")
    .setLabel("Task Title")
    .setStyle(TextInputStyle.Short)
    .setValue(task.title.slice(0, 100))
    .setRequired(true)
    .setMaxLength(100);

  const durationInput = new TextInputBuilder()
    .setCustomId("edit_task_duration")
    .setLabel("Estimated Time (e.g. 45m, 1h 30m, 90)")
    .setStyle(TextInputStyle.Short)
    .setValue(task.estimatedMinutes ? `${task.estimatedMinutes}m` : "")
    .setPlaceholder("e.g. 45m or 1h")
    .setRequired(false)
    .setMaxLength(20);

  const deadlineStr = task.deadline
    ? formatDeadlineForInput(new Date(task.deadline), timeZone)
    : "";

  const deadlineInput = new TextInputBuilder()
    .setCustomId("edit_task_deadline")
    .setLabel("Deadline (e.g. today 6pm, tomorrow, 2d)")
    .setStyle(TextInputStyle.Short)
    .setValue(deadlineStr)
    .setPlaceholder("e.g. today 6pm, tomorrow, Friday")
    .setRequired(false)
    .setMaxLength(30);

  const notesInput = new TextInputBuilder()
    .setCustomId("edit_task_notes")
    .setLabel("Notes or Subtasks (Optional)")
    .setStyle(TextInputStyle.Paragraph)
    .setValue(task.description?.slice(0, 500) ?? "")
    .setRequired(false)
    .setMaxLength(500);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(titleInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(durationInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(deadlineInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(notesInput)
  );

  return modal;
}

export function createTimerReflectionModal(label: string = "Focus Sprint"): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:enzo:session_reflection")
    .setTitle(`🏆 Session Complete: ${label.slice(0, 20)}`);

  const winsInput = new TextInputBuilder()
    .setCustomId("reflection_accomplished")
    .setLabel("What Did You Accomplish?")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Summarize your key wins, problems solved, or pages read...")
    .setRequired(true)
    .setMaxLength(1000);

  const nextStepInput = new TextInputBuilder()
    .setCustomId("reflection_next")
    .setLabel("Next Focus Step (Optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("What is your next task or break activity?")
    .setRequired(false)
    .setMaxLength(200);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(winsInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(nextStepInput)
  );

  return modal;
}

export function createTimerExtendModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:enzo:timer_extend")
    .setTitle("⏱️ Add Extra Focus Time");

  const minutesInput = new TextInputBuilder()
    .setCustomId("extend_minutes")
    .setLabel("Duration to Add (e.g. 15m, 1h, 1h 30m)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 15m, 1h, 1.5h")
    .setValue("15m")
    .setRequired(true)
    .setMaxLength(15);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(minutesInput)
  );

  return modal;
}

export function createCustomPomodoroModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:enzo:custom_pomodoro")
    .setTitle("⏱️ Custom Focus & Break Timer");

  const workMinutes = new TextInputBuilder()
    .setCustomId("pomo_work")
    .setLabel("Focus Duration (e.g. 45m, 1h 30m, 1.5h)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 45m, 1h 30m, 1.5h, 90")
    .setRequired(true)
    .setMaxLength(15);

  const breakMinutes = new TextInputBuilder()
    .setCustomId("pomo_break")
    .setLabel("Break Duration (e.g. 10m, 0 for none)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 10m or 0")
    .setRequired(true)
    .setMaxLength(10);

  const tagInput = new TextInputBuilder()
    .setCustomId("pomo_tag")
    .setLabel("Session Subject / Focus Goal")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. Deep Coding, Essay Research")
    .setRequired(false)
    .setMaxLength(60);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(workMinutes),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(breakMinutes),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(tagInput)
  );

  return modal;
}

export function createNightCheckinModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:enzo:night_checkin")
    .setTitle("🌙 Night Accountability Check-In");

  const winsInput = new TextInputBuilder()
    .setCustomId("night_wins")
    .setLabel("What Did You Accomplish Today?")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("List your key wins, milestones achieved, or completed tasks...")
    .setRequired(true)
    .setMaxLength(1000);

  const frictionInput = new TextInputBuilder()
    .setCustomId("night_friction")
    .setLabel("Challenges & What Held You Back? (Optional)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Distractions, friction points, or unfinished goals...")
    .setRequired(false)
    .setMaxLength(1000);

  const tomorrowInput = new TextInputBuilder()
    .setCustomId("night_tomorrow")
    .setLabel("Top Priority For Tomorrow")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("The #1 single most important task for tomorrow...")
    .setRequired(true)
    .setMaxLength(200);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(winsInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(frictionInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(tomorrowInput)
  );

  return modal;
}

// ==========================================
// 2. IVY (COMMUNITY & MODERATION) MODALS
// ==========================================

export function createWelcomeMessageModal(currentDesc?: string, currentColor?: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:ivy:welcome_message")
    .setTitle("👋 Custom Welcome Message");

  const descInput = new TextInputBuilder()
    .setCustomId("welcome_desc")
    .setLabel("Welcome Embed Text (supports variables)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Variables: {user}, {username}, {server}, {count}\nExample: Welcome {user} to {server}!")
    .setValue(currentDesc?.slice(0, 3900) ?? "")
    .setRequired(true)
    .setMaxLength(4000);

  const colorInput = new TextInputBuilder()
    .setCustomId("welcome_color")
    .setLabel("Embed Hex Color (e.g. #5865F2, #2ECC71)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("#5865F2")
    .setValue(currentColor ?? "#5865F2")
    .setRequired(false)
    .setMaxLength(7);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(descInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(colorInput)
  );

  return modal;
}

export function createAnnouncementModal(): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:ivy:announcement")
    .setTitle("📢 Compose Official Announcement");

  const titleInput = new TextInputBuilder()
    .setCustomId("announce_title")
    .setLabel("Announcement Headline")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. Community Update • Season 2 Kickoff")
    .setRequired(true)
    .setMaxLength(100);

  const bodyInput = new TextInputBuilder()
    .setCustomId("announce_body")
    .setLabel("Announcement Content (Markdown supported)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Type your announcement here...")
    .setRequired(true)
    .setMaxLength(3500);

  const pingInput = new TextInputBuilder()
    .setCustomId("announce_ping")
    .setLabel("Ping Option (@everyone, @here, none)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("none, here, or everyone")
    .setRequired(false)
    .setMaxLength(15);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(titleInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(bodyInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(pingInput)
  );

  return modal;
}

export function createBirthdayModal(defaultTimezone?: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:ivy:birthday")
    .setTitle("🎂 Register Your Birthday");

  const monthInput = new TextInputBuilder()
    .setCustomId("bday_month")
    .setLabel("Birth Month (1 - 12)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 8 for August")
    .setRequired(true)
    .setMaxLength(2);

  const dayInput = new TextInputBuilder()
    .setCustomId("bday_day")
    .setLabel("Birth Day (1 - 31)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 15")
    .setRequired(true)
    .setMaxLength(2);

  const timezoneInput = new TextInputBuilder()
    .setCustomId("bday_timezone")
    .setLabel("Timezone (UTC-12 to UTC+14)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. UTC+5:30, UTC+0, UTC-5")
    .setRequired(true)
    .setMaxLength(12);

  if (defaultTimezone) {
    timezoneInput.setValue(defaultTimezone.slice(0, 12));
  }

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(monthInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(dayInput),
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(timezoneInput)
  );

  return modal;
}

export function createModActionModal(action: string, targetUserId: string, targetUsername: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:ivy:mod_action:${action}:${targetUserId}`)
    .setTitle(`🛡️ Staff Action: ${action.toUpperCase()} (${targetUsername})`);

  const reasonInput = new TextInputBuilder()
    .setCustomId("mod_reason")
    .setLabel("Reason for this Moderation Action")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Explain violation of Bizzies community standards...")
    .setRequired(true)
    .setMaxLength(500);

  const rows: ActionRowBuilder<ModalActionRowComponentBuilder>[] = [
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(reasonInput)
  ];

  if (action === "timeout") {
    const durationInput = new TextInputBuilder()
      .setCustomId("mod_duration")
      .setLabel("Timeout Duration (e.g. 10m, 1h, 24h)")
      .setStyle(TextInputStyle.Short)
      .setPlaceholder("e.g. 10m, 1h, 24h, 7d")
      .setRequired(true)
      .setMaxLength(10);
    rows.push(new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(durationInput));
  }

  modal.addComponents(...rows);
  return modal;
}

export function createInstructionCustomModal(channelId: string, templateKey: string, initialText: string): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`modal:ivy:instruction_custom:${channelId}:${templateKey}`)
    .setTitle(`📜 Edit Channel Instructions`);

  const bodyInput = new TextInputBuilder()
    .setCustomId("instruction_body")
    .setLabel("Instruction Content")
    .setStyle(TextInputStyle.Paragraph)
    .setValue(initialText.slice(0, 3900))
    .setRequired(true)
    .setMaxLength(4000);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(bodyInput)
  );

  return modal;
}

// ==========================================
// 3. JAX (FOCUS MUSIC) MODALS
// ==========================================

export function createMusicVolumeModal(currentVolume: number = 70): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("modal:jax:volume")
    .setTitle("🔊 Set Jax Audio Volume");

  const volInput = new TextInputBuilder()
    .setCustomId("music_volume")
    .setLabel("Volume Percentage (1 - 100)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder(currentVolume.toString())
    .setValue(currentVolume.toString())
    .setRequired(true)
    .setMaxLength(3);

  modal.addComponents(
    new ActionRowBuilder<ModalActionRowComponentBuilder>().addComponents(volInput)
  );

  return modal;
}
