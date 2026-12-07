import type { BotCommand } from "../types/command.js";
import { pingCommand } from "./ping.js";
import { helpCommand } from "./help.js";
import { infoCommand } from "./info.js";
import { welcomeCommand } from "./welcome.js";
import { antiSpamCommand } from "./antispam.js";
import { remindCommand } from "./remind.js";
import { taskCommand } from "./task.js";
import { addCommand } from "./add.js";
import { deadlineCommand, reminderSettingsCommand } from "./deadline.js";
import { productivityCommand, dashboardCommand } from "./productivity.js";
import { checkinCommand, goalsCommand } from "./checkin.js";
import { communityCommand, leaderboardCommand } from "./community.js";
import { timerCommand } from "./timer.js";
import { studyCommand } from "./study.js";
import { quietRoomCommand } from "../bots/enzo/commands/quietroom.js";
import { instructionsCommand } from "../bots/ivy/commands/instructions.js";
import { moderationCommand } from "../bots/ivy/commands/moderation.js";
import { birthdayCommand } from "../bots/ivy/commands/birthday.js";
import { announceCommand } from "../bots/ivy/commands/announce.js";
import { musicCommand } from "../bots/jax/commands/music.js";
import { menuCommand } from "./menu.js";
import { enzoHubCommand } from "../bots/enzo/commands/enzoHub.js";
import { clockCommand } from "../bots/enzo/commands/clock.js";
import { ivyHubCommand } from "../bots/ivy/commands/ivyHub.js";
import { jaxHubCommand } from "../bots/jax/commands/jaxHub.js";

// Bot 01: Enzo (Productivity, Tasks, Timer, Focus-Room Management)
export const enzoCommands: BotCommand[] = [
  enzoHubCommand,
  clockCommand,
  addCommand,
  taskCommand,
  timerCommand,
  studyCommand,
  deadlineCommand,
  reminderSettingsCommand,
  productivityCommand,
  dashboardCommand,
  checkinCommand,
  goalsCommand,
  communityCommand,
  leaderboardCommand,
  quietRoomCommand
];

// Bot 02: Ivy (Moderation & Community Standards)
export const ivyCommands: BotCommand[] = [
  ivyHubCommand,
  instructionsCommand,
  moderationCommand,
  birthdayCommand,
  announceCommand,
  welcomeCommand,
  antiSpamCommand
];

// Bot 03: Jax (Focus & Ambience Music)
export const jaxCommands: BotCommand[] = [
  jaxHubCommand,
  musicCommand
];

// Common utility commands
export const coreCommands: BotCommand[] = [
  menuCommand,
  pingCommand,
  helpCommand,
  infoCommand,
  remindCommand
];

export const commands: BotCommand[] = [
  ...coreCommands,
  ...enzoCommands,
  ...ivyCommands,
  ...jaxCommands
];

export const commandMap = new Map(
  commands.map(command => [
    command.data.name,
    command
  ])
);
