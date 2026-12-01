import {
  type VoiceState,
  type Client,
  EmbedBuilder,
  PermissionsBitField
} from "discord.js";
import { prisma } from "../../../database/prisma.js";
import { getActiveUserTimer } from "./taskTimerService.js";
import { THEME } from "../../../utils/theme.js";

interface GracePeriodEntry {
  userId: string;
  guildId: string;
  channelId: string;
  type: "TIMER" | "CAMERA";
  timerHandle: NodeJS.Timeout;
  startedAt: number;
}

// In-memory grace period registry: key = `${userId}_${type}`
const activeGracePeriods = new Map<string, GracePeriodEntry>();

/**
 * Technical limitation notice: Must describe as camera-status check,
 * not human-presence or attention verification.
 */
export const CAMERA_DISCLAIMER =
  "ℹ️ **Notice on Camera Verification:** This is a Discord camera-status check (verifying your video stream is toggled on in the voice channel). The bot cannot and does not verify physical presence or attentiveness. Turn on your video stream to rejoin anytime!";

/**
 * Handle voice state updates for quiet rooms.
 * Triggered on voiceStateUpdate event.
 */
export async function handleVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState,
  client: Client
): Promise<void> {
  const member = newState.member;
  if (!member || member.user.bot) return;

  const guildId = newState.guild.id;

  // Fetch guild quiet room settings
  const settings = await prisma.guildSettings.findUnique({
    where: { guildId }
  });

  if (!settings || !settings.quietRoomChannelIds) return;

  let quietChannelIds: string[] = [];
  try {
    quietChannelIds = JSON.parse(settings.quietRoomChannelIds);
  } catch {
    quietChannelIds = [];
  }

  if (!Array.isArray(quietChannelIds) || quietChannelIds.length === 0) return;

  const joinedQuietRoom = newState.channelId && quietChannelIds.includes(newState.channelId);
  const leftQuietRoom = oldState.channelId && quietChannelIds.includes(oldState.channelId) && oldState.channelId !== newState.channelId;

  // Clear existing grace periods if member left the quiet room
  if (leftQuietRoom || !newState.channelId) {
    cancelGracePeriod(member.id, "TIMER");
    cancelGracePeriod(member.id, "CAMERA");
    return;
  }

  if (!joinedQuietRoom || !newState.channelId) return;

  // Check admin overrides or bypass roles
  if (member.permissions.has(PermissionsBitField.Flags.Administrator)) {
    return; // Admins are exempt
  }

  if (settings.quietRoomBypassRoleIds) {
    try {
      const bypassRoles: string[] = JSON.parse(settings.quietRoomBypassRoleIds);
      if (bypassRoles.some(r => member.roles.cache.has(r))) {
        return; // Member has a bypass role
      }
    } catch {
      // ignore
    }
  }

  const voiceChannel = newState.channel;
  const channelName = voiceChannel?.name ?? "Quiet Study Room";

  // 1. Check Active Focus Timer Requirement
  if (settings.quietRoomRequireTimer) {
    const activeTimer = await getActiveUserTimer(member.id);

    if (!activeTimer) {
      // Member does not have an active focus timer running!
      const graceKey = `${member.id}_TIMER`;
      if (!activeGracePeriods.has(graceKey)) {
        const graceSeconds = settings.quietRoomTimerGracePeriodSeconds || 120;

        // Send friendly warning DM
        const warningEmbed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("⏳ Quiet Room: Active Focus Timer Required")
          .setDescription(
            `>>> Welcome to **${channelName}**! This is a dedicated quiet study room.\nTo maintain focus integrity, members must have an active timer running.\n\n⚠️ **You have ${graceSeconds} seconds to start a timer** using \`/timer start\`, \`/study\`, or \`/task timer start\`.\nIf a timer is not started before the grace period ends, you will be disconnected automatically.`
          )
          .setFooter({ text: "Outliers Quiet Rooms • Mutual accountability" })
          .setTimestamp();

        member.send({ embeds: [warningEmbed] }).catch(() => null);

        const timerHandle = setTimeout(async () => {
          activeGracePeriods.delete(graceKey);

          // Re-verify if member is still in quiet room and still without a timer
          const currentVoice = member.voice;
          if (currentVoice.channelId && quietChannelIds.includes(currentVoice.channelId)) {
            const recheckTimer = await getActiveUserTimer(member.id);
            if (!recheckTimer) {
              try {
                await currentVoice.disconnect("Outliers Quiet Room: No active focus timer started within grace period");

                const disconnectEmbed = new EmbedBuilder()
                  .setColor(THEME.DANGER)
                  .setTitle("🔌 Disconnected from Quiet Room")
                  .setDescription(
                    `>>> You were disconnected from **${channelName}** because no active focus timer was detected after the ${graceSeconds}-second grace period.\n\n**To rejoin:**\n1. Start a timer with \`/timer start\`, \`/study\`, or \`/task timer start\`.\n2. Reconnect to the channel anytime!`
                  )
                  .setFooter({ text: "Outliers Quiet Rooms • Focus integrity" })
                  .setTimestamp();

                await member.send({ embeds: [disconnectEmbed] }).catch(() => null);
              } catch (err) {
                console.error("Failed to disconnect non-compliant quiet room member:", err);
              }
            }
          }
        }, graceSeconds * 1000);

        activeGracePeriods.set(graceKey, {
          userId: member.id,
          guildId,
          channelId: newState.channelId,
          type: "TIMER",
          timerHandle,
          startedAt: Date.now()
        });
      }
    } else {
      // User has an active timer, cancel any pending timer grace period
      cancelGracePeriod(member.id, "TIMER");
    }
  }

  // 2. Check Camera-Status Requirement (where Discord exposes video status)
  if (settings.quietRoomRequireCamera) {
    const isVideoEnabled = newState.selfVideo === true;

    if (!isVideoEnabled) {
      const cameraKey = `${member.id}_CAMERA`;
      if (!activeGracePeriods.has(cameraKey)) {
        const cameraGraceSeconds = settings.quietRoomCameraGracePeriodSeconds || 60;

        const warningEmbed = new EmbedBuilder()
          .setColor(THEME.WARNING)
          .setTitle("📹 Quiet Room: Camera Stream Required")
          .setDescription(
            `>>> Welcome to **${channelName}**! This room requires a camera video stream to encourage shared visual accountability.\n\n⚠️ **Please turn on your camera within ${cameraGraceSeconds} seconds** to remain in this room.\n\n${CAMERA_DISCLAIMER}`
          )
          .setFooter({ text: "Outliers Quiet Rooms • Visual accountability" })
          .setTimestamp();

        member.send({ embeds: [warningEmbed] }).catch(() => null);

        const timerHandle = setTimeout(async () => {
          activeGracePeriods.delete(cameraKey);

          const currentVoice = member.voice;
          if (currentVoice.channelId && quietChannelIds.includes(currentVoice.channelId)) {
            if (!currentVoice.selfVideo) {
              try {
                await currentVoice.disconnect("Outliers Quiet Room: Camera stream not enabled within grace period");

                const disconnectEmbed = new EmbedBuilder()
                  .setColor(THEME.DANGER)
                  .setTitle("🔌 Disconnected from Quiet Room (Camera Stream)")
                  .setDescription(
                    `>>> You were disconnected from **${channelName}** because your camera video stream was not enabled after the ${cameraGraceSeconds}-second grace period.\n\n${CAMERA_DISCLAIMER}\n\n**To rejoin:** Toggle your camera on in Discord voice and reconnect!`
                  )
                  .setFooter({ text: "Outliers Quiet Rooms • Camera-status check" })
                  .setTimestamp();

                await member.send({ embeds: [disconnectEmbed] }).catch(() => null);
              } catch (err) {
                console.error("Failed to disconnect camera non-compliant member:", err);
              }
            }
          }
        }, cameraGraceSeconds * 1000);

        activeGracePeriods.set(cameraKey, {
          userId: member.id,
          guildId,
          channelId: newState.channelId,
          type: "CAMERA",
          timerHandle,
          startedAt: Date.now()
        });
      }
    } else {
      // Camera is enabled, cancel any camera grace period
      cancelGracePeriod(member.id, "CAMERA");
    }
  }
}

export function cancelGracePeriod(userId: string, type: "TIMER" | "CAMERA"): void {
  const key = `${userId}_${type}`;
  const entry = activeGracePeriods.get(key);
  if (entry) {
    clearTimeout(entry.timerHandle);
    activeGracePeriods.delete(key);
  }
}

/**
 * Configure quiet room settings for a guild.
 */
export async function configureQuietRoomSettings(params: {
  guildId: string;
  channelId?: string;
  removeChannelId?: string;
  requireTimer?: boolean;
  timerGracePeriodSeconds?: number;
  requireCamera?: boolean;
  cameraGracePeriodSeconds?: number;
  bypassRoleId?: string;
  removeBypassRoleId?: string;
}): Promise<{
  quietRoomChannelIds: string[];
  requireTimer: boolean;
  timerGracePeriodSeconds: number;
  requireCamera: boolean;
  cameraGracePeriodSeconds: number;
  bypassRoleIds: string[];
}> {
  const current = await prisma.guildSettings.findUnique({
    where: { guildId: params.guildId }
  });

  let channels: string[] = [];
  try {
    channels = current?.quietRoomChannelIds ? JSON.parse(current.quietRoomChannelIds) : [];
  } catch {
    channels = [];
  }

  let bypassRoles: string[] = [];
  try {
    bypassRoles = current?.quietRoomBypassRoleIds ? JSON.parse(current.quietRoomBypassRoleIds) : [];
  } catch {
    bypassRoles = [];
  }

  if (params.channelId && !channels.includes(params.channelId)) {
    channels.push(params.channelId);
  }
  if (params.removeChannelId) {
    channels = channels.filter(id => id !== params.removeChannelId);
  }

  if (params.bypassRoleId && !bypassRoles.includes(params.bypassRoleId)) {
    bypassRoles.push(params.bypassRoleId);
  }
  if (params.removeBypassRoleId) {
    bypassRoles = bypassRoles.filter(id => id !== params.removeBypassRoleId);
  }

  const updated = await prisma.guildSettings.upsert({
    where: { guildId: params.guildId },
    create: {
      guildId: params.guildId,
      quietRoomChannelIds: JSON.stringify(channels),
      quietRoomRequireTimer: params.requireTimer ?? true,
      quietRoomTimerGracePeriodSeconds: params.timerGracePeriodSeconds ?? 120,
      quietRoomRequireCamera: params.requireCamera ?? false,
      quietRoomCameraGracePeriodSeconds: params.cameraGracePeriodSeconds ?? 60,
      quietRoomBypassRoleIds: JSON.stringify(bypassRoles)
    },
    update: {
      quietRoomChannelIds: JSON.stringify(channels),
      quietRoomRequireTimer: params.requireTimer !== undefined ? params.requireTimer : undefined,
      quietRoomTimerGracePeriodSeconds: params.timerGracePeriodSeconds !== undefined ? params.timerGracePeriodSeconds : undefined,
      quietRoomRequireCamera: params.requireCamera !== undefined ? params.requireCamera : undefined,
      quietRoomCameraGracePeriodSeconds: params.cameraGracePeriodSeconds !== undefined ? params.cameraGracePeriodSeconds : undefined,
      quietRoomBypassRoleIds: JSON.stringify(bypassRoles)
    }
  });

  return {
    quietRoomChannelIds: channels,
    requireTimer: updated.quietRoomRequireTimer,
    timerGracePeriodSeconds: updated.quietRoomTimerGracePeriodSeconds,
    requireCamera: updated.quietRoomRequireCamera,
    cameraGracePeriodSeconds: updated.quietRoomCameraGracePeriodSeconds,
    bypassRoleIds: bypassRoles
  };
}
