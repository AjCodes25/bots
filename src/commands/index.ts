import type { BotCommand } from "../types/command.js";
import { pingCommand } from "./ping.js";
import { welcomeCommand } from "./welcome.js";
import { antiSpamCommand } from "./antispam.js";
import { remindCommand } from "./remind.js";
import { addCommand } from "./add.js";
import { mytaskCommand, findmytaskCommand } from "./mytask.js";
import { completedCommand, incompleteCommand } from "./taskStatus.js";
import { deadlineCommand } from "./deadline.js";
import { dashboardCommand } from "./productivity.js";
import { leaderboardCommand } from "./community.js";
import { timerCommand } from "./timer.js";
import { setTimezoneCommand } from "./timezone.js";
import { instructionsCommand } from "../bots/ivy/commands/instructions.js";
import { moderationCommand } from "../bots/ivy/commands/moderation.js";
import { birthdayCommand, setBirthdayCommand, removeBirthdayCommand } from "../bots/ivy/commands/birthday.js";
import { announceCommand } from "../bots/ivy/commands/announce.js";
import { musicCommand } from "../bots/jax/commands/music.js";
import { enzoHubCommand } from "../bots/enzo/commands/enzoHub.js";
import { ivyHubCommand } from "../bots/ivy/commands/ivyHub.js";
import { jaxHubCommand } from "../bots/jax/commands/jaxHub.js";

// Bot 01: Enzo (Productivity, Tasks, Timer, Focus-Room Management)
export const enzoCommands: BotCommand[] = [
  enzoHubCommand,
  addCommand,
  mytaskCommand,
  findmytaskCommand,
  completedCommand,
  incompleteCommand,
  timerCommand,
  setTimezoneCommand,
  deadlineCommand,
  dashboardCommand,
  leaderboardCommand
];

// Bot 02: Ivy (Moderation & Community Standards)
export const ivyCommands: BotCommand[] = [
  ivyHubCommand,
  instructionsCommand,
  moderationCommand,
  birthdayCommand,
  setBirthdayCommand,
  removeBirthdayCommand,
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
  pingCommand,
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
