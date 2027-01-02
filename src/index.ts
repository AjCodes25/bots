import "dotenv/config";
import http from "node:http";
import { Client, GatewayIntentBits, Partials } from "discord.js";
import { prisma } from "./database/prisma.js";
import { registerReadyEvent } from "./events/ready.js";
import { registerCommandHandler } from "./handlers/commandHandler.js";
import { registerGuildMemberAddEvent } from "./events/guildMemberAdd.js";
import { registerGuildMemberRemoveEvent } from "./events/guildMemberRemove.js";
import { registerMessageCreateEvent } from "./events/messageCreate.js";
import { registerVoiceStateUpdateEvent, registerCameraRuleEvent } from "./events/voiceStateUpdate.js";
import { initReminderScheduler } from "./modules/reminders/reminderService.js";
import { initDeadlineScheduler } from "./modules/tasks/deadlineScheduler.js";
import { initNightCheckinScheduler } from "./modules/checkins/nightCheckinScheduler.js";
import { initDailyTodosScheduler } from "./ui/dashboards/enzoDashboard.js";
import { initWeeklyLeaderboardScheduler } from "./modules/community/weeklyLeaderboardScheduler.js";
import { initRankSyncScheduler } from "./modules/community/rankService.js";
import { initTaskTimerScheduler } from "./bots/enzo/modules/taskTimerService.js";
import { initStudySessionScheduler } from "./modules/study/studyService.js";
import { checkDailyBirthdays } from "./bots/ivy/modules/birthdayService.js";
import { initIvyIcebreakerScheduler } from "./bots/ivy/modules/chatAndIcebreakerService.js";
import { initIvyBumpReminderScheduler } from "./bots/ivy/modules/bumpReminderService.js";

// Tokens
const enzoToken = process.env.ENZO_TOKEN || process.env.DISCORD_TOKEN;
const ivyToken = process.env.IVY_TOKEN;
const jaxToken: string | undefined = undefined; // Disabled for now

function createBotClient(): Client {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.GuildVoiceStates
    ],
    partials: [Partials.Channel, Partials.Message]
  });

  client.on("error", err => {
    console.error(`[${client.user?.tag || "Bot"}] Client error:`, err);
  });

  return client;
}

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", error => {
  console.error("Uncaught Exception:", error);
});

// Clients
let enzoClient: Client | null = null;
let ivyClient: Client | null = null;
let jaxClient: Client | null = null;

if (enzoToken) {
  enzoClient = createBotClient();
  registerReadyEvent(enzoClient);
  registerCommandHandler(enzoClient);
  registerVoiceStateUpdateEvent(enzoClient);

  // Fallback if Ivy token is not provided
  if (!ivyToken) {
    registerGuildMemberAddEvent(enzoClient);
    registerGuildMemberRemoveEvent(enzoClient);
    registerMessageCreateEvent(enzoClient);
    registerCameraRuleEvent(enzoClient);
  }
}

if (ivyToken) {
  ivyClient = createBotClient();
  registerReadyEvent(ivyClient);
  registerCommandHandler(ivyClient);
  registerGuildMemberAddEvent(ivyClient);
  registerGuildMemberRemoveEvent(ivyClient);
  registerMessageCreateEvent(ivyClient);
  registerCameraRuleEvent(ivyClient);
}

if (jaxToken) {
  jaxClient = createBotClient();
  registerReadyEvent(jaxClient);
  registerCommandHandler(jaxClient);
  registerVoiceStateUpdateEvent(jaxClient);
}

async function startBot() {
  try {
    await prisma.$connect();
    console.log("Database connected successfully.");
    console.log("==========================================");

    let anyOnline = false;

    // 1. Start Enzo
    if (enzoClient && enzoToken) {
      try {
        await enzoClient.login(enzoToken);
        console.log(`🚀 Bot 01 (Enzo - Productivity): ONLINE [${enzoClient.user?.tag}]`);
        anyOnline = true;
        initReminderScheduler(enzoClient);
        initDeadlineScheduler(enzoClient);
        initNightCheckinScheduler(enzoClient);
        initDailyTodosScheduler(enzoClient);
        initWeeklyLeaderboardScheduler(enzoClient);
        void initTaskTimerScheduler(enzoClient);
        void initStudySessionScheduler(enzoClient);
      } catch (err: any) {
        console.error(`❌ Bot 01 (Enzo) Failed to login: ${err.message}. Please check ENZO_TOKEN in .env!`);
      }
    } else {
      console.log("ℹ️ Bot 01 (Enzo): No token provided in .env");
    }

    // 2. Start Ivy
    if (ivyClient && ivyToken) {
      try {
        await ivyClient.login(ivyToken);
        console.log(`🛡️ Bot 02 (Ivy - Moderation & Community): ONLINE [${ivyClient.user?.tag}]`);
        anyOnline = true;
        initIvyIcebreakerScheduler(ivyClient);
        void initIvyBumpReminderScheduler(ivyClient);

        // Scheduled New Year 2027 announcement at 12:00 AM IST -> #updates
        {
          const nyTargetMs = new Date("2027-01-01T00:00:00+05:30").getTime();
          const nyCutoffMs = new Date("2027-01-01T06:00:00+05:30").getTime();
          let nySent = false;
          const nyTimer = setInterval(async () => {
            try {
              const now = Date.now();
              if (now < nyTargetMs) return;
              if (now >= nyCutoffMs || nySent) {
                clearInterval(nyTimer);
                return;
              }
              const already = await prisma.dailyCheckin
                .findFirst({
                  where: { userId: "NEW_YEAR_2027", date: "2027-01-01", type: "IVY_ANNOUNCEMENT" }
                })
                .catch(() => null);
              if (already) {
                nySent = true;
                clearInterval(nyTimer);
                return;
              }
              const ch = await ivyClient.channels.fetch("1585601695524593754").catch(() => null);
              if (!ch || !ch.isSendable()) return;
              nySent = true;
              await prisma.dailyCheckin
                .create({ data: { userId: "NEW_YEAR_2027", date: "2027-01-01", type: "IVY_ANNOUNCEMENT" } })
                .catch(() => null);
              await ch.send({
                content: `@everyone **Happy New Year** 🥂<a:meongcool:1581903809410506872>\nA new year, a fresh start, and a wonderful journey ahead! <a:Cute:1581902497226686554>\n\nHopefully, 2026 was an enjoyable year for you. You learned new things, gained experiences, made memories, and grew in ways you might not even realise. Let's step into 2027 with a positive mindset, fresh energy, and hope for what's ahead.\n\nMay this year bring you new opportunities, better habits, meaningful connections, and plenty of reasons to be proud of yourself. Hopefully, you achieve everything you've been working toward and tick off everything on your bucket list! <a:extremeteamwork:1581973899833245857>\n\nThank you for being a part of our little community and making it a warm place to work, connect, and grow. ♡\nLet's keep showing up, supporting one another, and making progress <a:ghost_heart:1585936291101540352>`,
                allowedMentions: { parse: ["everyone"] }
              });
              clearInterval(nyTimer);
              console.log("🎆 Sent New Year 2027 announcement to #updates via Ivy!");
            } catch (err) {
              console.error("Failed to send New Year 2027 announcement:", err);
            }
          }, 15_000);
        }
      } catch (err: any) {
        console.error(`❌ Bot 02 (Ivy) Failed to login: ${err.message}. Please check IVY_TOKEN in .env!`);
      }
    } else {
      console.log("ℹ️ Bot 02 (Ivy): Running unified under Enzo until IVY_TOKEN is configured in .env");
    }

    // 3. Start Jax
    if (jaxClient && jaxToken) {
      try {
        await jaxClient.login(jaxToken);
        console.log(`🎶 Bot 03 (Jax - Focus Music): ONLINE [${jaxClient.user?.tag}]`);
        anyOnline = true;
      } catch (err: any) {
        console.error(`❌ Bot 03 (Jax) Failed to login: ${err.message}. Please check JAX_TOKEN in .env!`);
      }
    } else {
      console.log("ℹ️ Bot 03 (Jax): Running unified under Enzo until JAX_TOKEN is configured in .env");
    }

    console.log("==========================================");

    if (!anyOnline) {
      console.error("⚠️ No bots could be brought online. Please check your bot tokens in .env!");
    }

    // Optional HTTP health endpoint for cloud hosts (Railway / Render / HF Spaces)
    if (process.env.PORT) {
      const port = parseInt(process.env.PORT, 10) || 3000;
      healthServer = http.createServer((_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            bots: {
              enzo: enzoClient?.isReady() ?? false,
              ivy: ivyClient?.isReady() ?? false,
              jax: jaxClient?.isReady() ?? false
            }
          })
        );
      });
      healthServer.listen(port, "0.0.0.0", () => {
        console.log(`🌐 Health endpoint listening on port ${port}`);
      });
    }

    // Periodic birthday check (strictly via Ivy every 30 minutes in IST)
    if (ivyClient) {
      setInterval(() => {
        checkDailyBirthdays(ivyClient).catch(console.error);
      }, 30 * 60 * 1000);
      checkDailyBirthdays(ivyClient).catch(console.error);
    }

    // Periodic focus rank role + nickname sync
    const rankClient = ivyClient || enzoClient;
    if (rankClient) {
      initRankSyncScheduler(rankClient);
    }

  } catch (error) {
    console.error("Failed to start Bizzies Bot Suite:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
}

let healthServer: http.Server | null = null;

async function shutdown() {
  console.log("Shutting down Bizzies Bot Suite...");
  if (healthServer) healthServer.close();
  if (enzoClient) enzoClient.destroy();
  if (ivyClient) ivyClient.destroy();
  if (jaxClient) jaxClient.destroy();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

startBot();
