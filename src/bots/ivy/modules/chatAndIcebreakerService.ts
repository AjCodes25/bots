import { type Client, type Message, type TextChannel } from "discord.js";
import { getGuildSettings } from "../../../services/guildService.js";

const QUIET_THRESHOLD_MS = 4 * 60 * 60 * 1000; // 4 hours of quiet in #general
const ICEBREAKER_COOLDOWN_MS = 6 * 60 * 60 * 1000; // At most once per 6 hours
const CHECK_INTERVAL_MS = 15 * 60 * 1000; // Check every 15 minutes
const USER_REPLY_COOLDOWN_MS = 5 * 1000;

const lastHumanMessageAt = new Map<string, number>();
const lastIcebreakerAt = new Map<string, number>();
const lastIcebreakerMsgId = new Map<string, string>();
const recentIcebreakerIndices = new Map<string, number[]>();
const userChatCooldowns = new Map<string, number>();

const ICEBREAKERS: string[] = [
  "heyy everyone, what's up?",
  "wassup guyss!!",
  "not me checking here again 😭",
  "yoo, how's everyone's day going?",
  "anyone alive here? 👀",
  "what's the vibe today?",
  "what are you guys upto rn?",
  "how's life treating you lately?",
  "anyone got plans for today?",
  "what's everyone listening to these days?",
  "what did you guys do today?",
  "how's the week going so far?",
  "okayy, what's the gossip?",
  "what's everyone watching lately?",
  "anybody got something interesting to share?",
  "hope we're all surviving the week lmao",
  "y'all been quiet lately 😭",
  "somebody tell me something interesting!"
];

const CASUAL_REPLIES = [
  "heyy {user}! how's your day going?",
  "yoo {user}!! what are you up to rn?",
  "hey {user} 👀 what's the vibe today?",
  "hii {user}! hope your week's going well ✨",
  "hey {user}! anything interesting happening today?"
];

function isGeneralChannel(channel: Message["channel"]): boolean {
  return "name" in channel && typeof channel.name === "string" && channel.name.toLowerCase().includes("general");
}

function getLocalHour(timezone: string): number {
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false
    }).format(new Date());
    return parseInt(hourStr, 10) % 24;
  } catch {
    return new Date().getHours();
  }
}

export async function handleIvyGeneralChat(message: Message): Promise<boolean> {
  if (!message.guild || message.author.bot) return false;
  if (!isGeneralChannel(message.channel)) return false;

  // Record human activity in #general so icebreakers wait until chat is genuinely quiet
  lastHumanMessageAt.set(message.guild.id, Date.now());

  const botId = message.client.user?.id;
  if (!botId) return false;

  const isMentioned = message.mentions.has(botId);
  let isReplyToIvy = false;

  if (!isMentioned && message.reference?.messageId) {
    const refMsg = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg?.author.id === botId) {
      isReplyToIvy = true;
    }
  }

  if (!isMentioned && !isReplyToIvy) return false;

  const now = Date.now();
  const prevCooldown = userChatCooldowns.get(message.author.id) ?? 0;
  if (now - prevCooldown < USER_REPLY_COOLDOWN_MS) return true;
  userChatCooldowns.set(message.author.id, now);

  const reply = CASUAL_REPLIES[Math.floor(Math.random() * CASUAL_REPLIES.length)]!.replace(
    "{user}",
    `<@${message.author.id}>`
  );

  await message.reply({
    content: reply,
    allowedMentions: { repliedUser: true }
  }).catch(() => null);

  return true;
}

function pickNextIcebreaker(guildId: string): string {
  const recent = recentIcebreakerIndices.get(guildId) ?? [];
  const available = ICEBREAKERS.map((_, i) => i).filter(i => !recent.includes(i));
  const pool = available.length > 0 ? available : ICEBREAKERS.map((_, i) => i);
  const chosenIdx = pool[Math.floor(Math.random() * pool.length)]!;

  const updated = [...recent, chosenIdx].slice(-6);
  recentIcebreakerIndices.set(guildId, updated);
  return ICEBREAKERS[chosenIdx]!;
}

async function runIcebreakerCheck(client: Client): Promise<void> {
  const now = Date.now();

  for (const guild of client.guilds.cache.values()) {
    try {
      const settings = await getGuildSettings(guild.id);
      const localHour = getLocalHour(settings.timezone || "Asia/Kolkata");
      // Only post icebreakers during daytime/evening hours (9:00 - 22:59)
      if (localHour < 9 || localHour >= 23) continue;

      const lastBreaker = lastIcebreakerAt.get(guild.id) ?? 0;
      if (now - lastBreaker < ICEBREAKER_COOLDOWN_MS) continue;

      let generalChannel = guild.channels.cache.find(
        c => c.isTextBased() && c.name.toLowerCase().includes("general")
      ) as TextChannel | undefined;

      if (!generalChannel) {
        const fetched = await guild.channels.fetch().catch(() => null);
        generalChannel = fetched?.find(
          c => c !== null && c.isTextBased() && c.name.toLowerCase().includes("general")
        ) as TextChannel | undefined;
      }

      if (!generalChannel || !generalChannel.isSendable()) continue;

      // Check latest messages in #general
      const latestMsgs = await generalChannel.messages.fetch({ limit: 5 }).catch(() => null);
      const latestMsg = latestMsgs?.first();

      // Don't post another icebreaker if the very last message was already Ivy's icebreaker
      const prevBreakerId = lastIcebreakerMsgId.get(guild.id);
      if (latestMsg && (latestMsg.id === prevBreakerId || latestMsg.author.id === client.user?.id)) {
        continue;
      }

      const lastHumanInCache = lastHumanMessageAt.get(guild.id);
      const latestHumanMsg = latestMsgs?.find(m => !m.author.bot);
      const lastActivity = lastHumanInCache ?? latestHumanMsg?.createdTimestamp ?? 0;

      if (now - lastActivity < QUIET_THRESHOLD_MS) continue;

      const prompt = pickNextIcebreaker(guild.id);
      const sent = await generalChannel.send({ content: prompt }).catch(() => null);
      if (sent) {
        lastIcebreakerAt.set(guild.id, now);
        lastIcebreakerMsgId.set(guild.id, sent.id);
      }
    } catch (err) {
      console.error(`Error in Ivy icebreaker check for guild ${guild.id}:`, err);
    }
  }
}

export function initIvyIcebreakerScheduler(client: Client): void {
  setTimeout(() => {
    runIcebreakerCheck(client).catch(console.error);
  }, 60 * 1000);

  setInterval(() => {
    runIcebreakerCheck(client).catch(console.error);
  }, CHECK_INTERVAL_MS);

  console.log("💬 Ivy #general icebreaker scheduler initialized.");
}
