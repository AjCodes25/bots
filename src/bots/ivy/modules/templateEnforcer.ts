import {
  type Message,
  PermissionsBitField,
  EmbedBuilder
} from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { WARNING_MESSAGES } from "./instructionTemplates.js";
import { THEME } from "../../../utils/theme.js";

interface ValidationResult {
  valid: boolean;
  violationType?: "INCORRECT_FORMAT" | "UNRELATED";
  reason?: string;
}

const INTRO_TEMPLATE_COPYABLE = `\`\`\`
Introduce Yourself ♡

- Name
[Your name or nickname]

- Age
[Your age]

- Country & Timezone
[e.g., India, IST]

- Profession
[What you study or do]

- Hobbies & Interests
[Things you enjoy]

- About Me
[A little about yourself and what brings you here]
\`\`\``;

export function validateMessageAgainstTemplate(content: string, templateName: string): ValidationResult {
  const lower = content.toLowerCase().trim();

  if (templateName === "INTRODUCTIONS") {
    if (!lower) {
      return {
        valid: false,
        violationType: "UNRELATED",
        reason: "Empty message. Please use the introduction template."
      };
    }

    const hasName = /\bname\b|\bnickname\b/.test(lower);
    const hasAge = /\bage\b/.test(lower);
    const hasCountry = /\bcountry\b|\btimezone\b|\btz\b/.test(lower);
    const hasProfession = /\bprofession\b|\bwork\b|\bstudy\b|\bstudent\b|\bpursuing\b/.test(lower);
    const hasHobbies = /\bhobbies\b|\binterests\b/.test(lower);
    const hasAbout = /\babout\s*me\b|\babout\b/.test(lower);

    const score = [hasName, hasAge, hasCountry, hasProfession, hasHobbies, hasAbout].filter(Boolean).length;
    const isUnfilledPlaceholder = lower.includes("[your name or nickname]") || lower.includes("[your age]");

    if (score >= 4 && !isUnfilledPlaceholder) {
      return { valid: true };
    }

    return {
      valid: false,
      violationType: "INCORRECT_FORMAT",
      reason: "Please follow the #introductions template."
    };
  }

  // If message is very short (under 25 characters) or casual greeting, it's unrelated
  if (lower.length < 25) {
    return {
      valid: false,
      violationType: "UNRELATED",
      reason: "Message was too short or did not follow the channel's designated purpose."
    };
  }

  if (templateName === "WEEKLY_GOALS") {
    const hasGoals = lower.includes("goals") || lower.includes("top 3") || lower.includes("goal 1");
    const hasAction = lower.includes("action") || lower.includes("plan");
    const hasHabit = lower.includes("habit") || lower.includes("distract") || lower.includes("week");

    const score = [hasGoals, hasAction, hasHabit].filter(Boolean).length;
    if (score >= 2) {
      return { valid: true };
    }

    return {
      valid: false,
      violationType: "INCORRECT_FORMAT",
      reason: "Missing weekly goals template sections (Top 3 Goals, Action Plan, or Habit)."
    };
  }

  if (templateName === "12_WEEK_YEAR") {
    const has12Week = lower.includes("12-week") || lower.includes("12 week") || lower.includes("period");
    const hasGoals = lower.includes("goal") || lower.includes("priority");
    const hasResults = lower.includes("results") || lower.includes("actions") || lower.includes("commitment");

    const score = [has12Week, hasGoals, hasResults].filter(Boolean).length;
    if (score >= 2) {
      return { valid: true };
    }

    return {
      valid: false,
      violationType: "INCORRECT_FORMAT",
      reason: "Missing 12-week goal-setting template sections."
    };
  }

  return { valid: true };
}

/**
 * Enforces posting templates in designated channels.
 * Called from messageCreate event.
 */
export async function enforceTemplateOnMessage(message: Message): Promise<boolean> {
  if (message.author.bot || !message.guild) return false;

  // Exempt administrators and moderators
  if (message.member?.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
    return false;
  }

  const channelId = message.channel.id;
  const channelName = ("name" in message.channel ? (message.channel as any).name : "").toLowerCase();

  // Check if this channel is in TemplateChannel table or matches known channel names
  const templateChannel = await prisma.templateChannel.findUnique({
    where: { channelId }
  });

  let templateName = templateChannel?.templateName;

  // Auto-detect template channels by name if not explicitly configured in DB
  if (!templateName) {
    if (channelName.includes("introduction")) templateName = "INTRODUCTIONS";
    else if (channelName.includes("weekly-goal")) templateName = "WEEKLY_GOALS";
    else if (channelName.includes("12-week")) templateName = "12_WEEK_YEAR";
  }

  if (!templateName) return false;

  const result = validateMessageAgainstTemplate(message.content, templateName);
  if (result.valid) return false; // Message complies!

  // Message violates template!
  try {
    // 1. Delete non-compliant message
    await message.delete();

    // 2. Check for recent prior violations by this member in this channel (past 7 days)
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const priorViolations = await prisma.warning.count({
      where: {
        guildId: message.guild.id,
        userId: message.author.id,
        channelId,
        createdAt: { gte: sevenDaysAgo }
      }
    });

    let warningText = "";
    const isRepeated = priorViolations >= 1;

    if (isRepeated) {
      warningText = WARNING_MESSAGES.REPEATED_VIOLATION(message.author.id, `<#${channelId}>`);
    } else if (result.violationType === "UNRELATED") {
      warningText = WARNING_MESSAGES.UNRELATED_MESSAGE(message.author.id, `<#${channelId}>`);
    } else {
      warningText = WARNING_MESSAGES.INCORRECT_FORMAT(message.author.id, `<#${channelId}>`);
    }

    // 3. Record warning in database
    await prisma.warning.create({
      data: {
        guildId: message.guild.id,
        userId: message.author.id,
        rule: `Template Enforcement: #${channelName}`,
        reason: result.reason || "Did not follow required channel template",
        actionTaken: isRepeated ? "REPEATED_TEMPLATE_WARNING" : "TEMPLATE_WARNING",
        channelId,
        source: "IVY_TEMPLATE_ENFORCER"
      }
    });

    // For #introductions, DM the user directly with the copyable introduction template
    if (templateName === "INTRODUCTIONS") {
      const dmSent = await message.author
        .send({
          content:
            `Hey <@${message.author.id}>! Your message in <#${channelId}> was removed because it didn't follow the introduction template.\n` +
            `This is the introduction template — please go through it, fill it out, and repost it there:\n` +
            INTRO_TEMPLATE_COPYABLE
        })
        .then(() => true)
        .catch(() => false);

      if (!dmSent && "send" in message.channel) {
        const fallbackNotice = await (message.channel as any)
          .send({
            content: `⚠️ <@${message.author.id}>, please follow the introduction template in <#1571090972152963112> (I couldn't DM you because your DMs are closed).`
          })
          .catch(() => null);
        if (fallbackNotice) {
          setTimeout(() => {
            fallbackNotice.delete().catch(() => null);
          }, 15000);
        }
      }

      return true;
    }

    // 4. Send automated warning message tagging member
    const warningEmbed = new EmbedBuilder()
      .setColor(isRepeated ? THEME.DANGER : THEME.WARNING)
      .setDescription(warningText)
      .setFooter({ text: "Ivy Moderation • Keeping Bizzies organized" })
      .setTimestamp();

    if ("send" in message.channel) {
      const notice = await (message.channel as any).send({
        content: `⚠️ <@${message.author.id}>`,
        embeds: [warningEmbed]
      });

      // Auto-delete warning notice after 25 seconds to keep channel clean
      setTimeout(() => {
        notice.delete().catch(() => null);
      }, 25000);
    }

    return true;
  } catch (error) {
    console.error("Failed to enforce template on message:", error);
    return false;
  }
}
