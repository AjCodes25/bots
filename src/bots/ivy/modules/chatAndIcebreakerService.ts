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
let cachedGroqModel: string | null = null;

interface IcebreakerPrompt {
  text: string;
  reactions?: string[];
}

const ICEBREAKERS: IcebreakerPrompt[] = [
  {
    text: "☕ **Quick vibe check!** Coffee, tea, or pure willpower right now?",
    reactions: ["☕", "🍵", "⚡"]
  },
  {
    text: "🌅 **This or That:** Early bird morning grind or night owl late-night focus?",
    reactions: ["🌅", "🦉"]
  },
  {
    text: "🎧 **Study soundtrack check:** Lo-fi / ambient beats or total silence?",
    reactions: ["🎧", "🤫"]
  },
  {
    text: "🎯 What's **one small win** you want to knock out before today ends?"
  },
  {
    text: "🔋 How's everyone's energy level today?\n🟢 Locked in  |  🟡 Getting there  |  🔴 Need a break",
    reactions: ["🟢", "🟡", "🔴"]
  },
  {
    text: "📚 What are you working on or learning right now? Drop it below so we can hype you up!"
  },
  {
    text: "⏳ **Pomodoro style check:** Classic 25/5 sprints or 50/10 deep focus blocks?",
    reactions: ["🍅", "📚"]
  },
  {
    text: "📱 Honest check: has your phone stolen your focus today, or are you winning the battle?",
    reactions: ["🏆", "😅"]
  },
  {
    text: "💧 **Hydration + posture check!** Take a sip of water and unclench your shoulders — what's next on your list?"
  },
  {
    text: "✨ If you could instantly master one skill this month, what would it be?"
  },
  {
    text: "🎶 Drop a song or playlist that always gets you into focus mode!"
  },
  {
    text: "🌙 What's something good that happened to you this week, big or small?"
  }
];

const FALLBACK_CHAT_REPLIES = [
  "Hey {user}! How's your day going so far? Working on anything fun today?",
  "Yo {user}! ✨ How's the focus energy looking right now?",
  "Hey {user}! Glad to see you around — what's on your plate today?",
  "Hi {user}! 💜 Remember to pace yourself and celebrate small wins today!",
  "Hey {user}! If you need a quick reset, grab some water and tackle just the next 15 minutes!"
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

async function generateAiReply(userName: string, userMessage: string, contextMessages: string[]): Promise<string | null> {
  const systemPrompt =
    "You are Ivy, a warm, witty, friendly community host in the Bizzies Discord server (a study/productivity & self-growth community). " +
    "Keep replies casual, natural, and concise (1-2 short sentences max). Encourage conversation naturally without sounding robotic or preachy.";

  const recentContext = contextMessages.length
    ? `Recent #general chat:\n${contextMessages.join("\n")}\n\n`
    : "";
  const prompt = `${recentContext}${userName} said to you: "${userMessage}"`;

  // 1. Gemini API
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 120, temperature: 0.8 }
          })
        }
      );
      if (res.ok) {
        const data: any = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text.slice(0, 400);
      } else {
        console.error(`Ivy Gemini API error ${res.status}:`, await res.text().catch(() => ""));
      }
    } catch (err) {
      console.error("Ivy Gemini API request failed:", err);
    }
  }

  // 2. Groq API (OpenAI-compatible)
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const callGroq = async (model: string) =>
      fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${groqKey}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt }
          ],
          max_tokens: 120,
          temperature: 0.8
        })
      });

    try {
      let modelToUse = cachedGroqModel || "llama-3.1-8b-instant";
      let res = await callGroq(modelToUse);

      // If the model isn't available on this Groq key, query /models once and pick an available chat model
      if (res.status === 404 || res.status === 400) {
        const modelsRes = await fetch("https://api.groq.com/openai/v1/models", {
          headers: { Authorization: `Bearer ${groqKey}` }
        }).catch(() => null);
        if (modelsRes?.ok) {
          const modelsJson: any = await modelsRes.json();
          const ids: string[] = (modelsJson?.data ?? []).map((m: any) => m.id).filter(Boolean);
          const preferred = [
            "llama-3.3-70b-versatile",
            "llama-3.1-8b-instant",
            "openai/gpt-oss-20b",
            "openai/gpt-oss-120b",
            "gemma2-9b-it",
            "mixtral-8x7b-32768"
          ];
          const picked =
            preferred.find(p => ids.includes(p)) ??
            ids.find(id => !id.includes("whisper") && !id.includes("guard") && !id.includes("tts"));
          if (picked && picked !== modelToUse) {
            modelToUse = picked;
            res = await callGroq(modelToUse);
          }
        }
      }

      if (res.ok) {
        cachedGroqModel = modelToUse;
        const data: any = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text.slice(0, 400);
      } else {
        console.error(`Ivy Groq API error ${res.status} (${modelToUse}):`, await res.text().catch(() => ""));
      }
    } catch (err) {
      console.error("Ivy Groq API request failed:", err);
    }
  }

  // 3. OpenAI API
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (openAiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt }
          ],
          max_tokens: 120,
          temperature: 0.8
        })
      });
      if (res.ok) {
        const data: any = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text.slice(0, 400);
      }
    } catch {
      // Fall through
    }
  }

  return null;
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

  const cleanedText = message.content.replace(new RegExp(`<@!?${botId}>`, "g"), "").trim();

  if ("sendTyping" in message.channel) {
    await message.channel.sendTyping().catch(() => null);
  }

  // Gather a few recent messages for context if an AI key is configured
  const recentMsgs = await message.channel.messages.fetch({ limit: 6 }).catch(() => null);
  const contextLines = recentMsgs
    ? Array.from(recentMsgs.values())
        .reverse()
        .filter(m => m.id !== message.id && m.content.trim().length > 0)
        .map(m => `${m.author.displayName}: ${m.content.slice(0, 120)}`)
    : [];

  const aiReply = await generateAiReply(
    message.member?.displayName ?? message.author.username,
    cleanedText || "Hey Ivy!",
    contextLines
  );

  const fallback = FALLBACK_CHAT_REPLIES[Math.floor(Math.random() * FALLBACK_CHAT_REPLIES.length)]!.replace(
    "{user}",
    `<@${message.author.id}>`
  );

  await message.reply({
    content: aiReply ?? fallback,
    allowedMentions: { repliedUser: true }
  }).catch(() => null);

  return true;
}

function pickNextIcebreaker(guildId: string): IcebreakerPrompt {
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
      const sent = await generalChannel.send({ content: prompt.text }).catch(() => null);
      if (sent) {
        lastIcebreakerAt.set(guild.id, now);
        lastIcebreakerMsgId.set(guild.id, sent.id);
        if (prompt.reactions) {
          for (const emoji of prompt.reactions) {
            await sent.react(emoji).catch(() => null);
          }
        }
      }
    } catch (err) {
      console.error(`Error in Ivy icebreaker check for guild ${guild.id}:`, err);
    }
  }
}

export function initIvyIcebreakerScheduler(client: Client): void {
  // Seed timestamps shortly after startup, then check every 15 minutes
  setTimeout(() => {
    runIcebreakerCheck(client).catch(console.error);
  }, 60 * 1000);

  setInterval(() => {
    runIcebreakerCheck(client).catch(console.error);
  }, CHECK_INTERVAL_MS);

  const activeProvider = process.env.GEMINI_API_KEY?.trim()
    ? "Gemini"
    : process.env.GROQ_API_KEY?.trim()
      ? "Groq"
      : process.env.OPENAI_API_KEY?.trim()
        ? "OpenAI"
        : "None (fallback replies)";
  console.log(`💬 Ivy #general chat & icebreaker scheduler initialized (AI: ${activeProvider}).`);
}
