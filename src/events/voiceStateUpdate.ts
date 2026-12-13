import { Events, type Client, type VoiceState } from "discord.js";
import { handleVoiceStateUpdate } from "../bots/enzo/modules/quietRoomService.js";

const WARN_MS = 10 * 60 * 1000; // 10 minutes
const KICK_MS = 15 * 60 * 1000; // 15 minutes

interface CamTimers {
  warnTimeout: NodeJS.Timeout;
  kickTimeout: NodeJS.Timeout;
}

const camOffTimers = new Map<string, CamTimers>();

function clearCamTimers(key: string): void {
  const existing = camOffTimers.get(key);
  if (!existing) return;
  clearTimeout(existing.warnTimeout);
  clearTimeout(existing.kickTimeout);
  camOffTimers.delete(key);
}

function isCameraRequiredChannel(channelName?: string | null): boolean {
  if (!channelName) return false;
  const lower = channelName.toLowerCase();
  return (
    lower.includes("quiet room") ||
    lower.includes("quite room") ||
    lower.includes("girls only") ||
    lower.includes("girls-only")
  );
}

function handleCameraRule(newState: VoiceState): void {
  const member = newState.member;
  if (!member || member.user.bot) return;

  const key = `${newState.guild.id}:${member.id}`;
  const channel = newState.channel;
  const channelName = channel?.name ?? "";

  // Left voice channel, moved to a non-cam channel, or turned camera ON -> clear timers
  if (!newState.channelId || !isCameraRequiredChannel(channelName) || newState.selfVideo) {
    clearCamTimers(key);
    return;
  }

  // Already tracking camera-off for this user
  if (camOffTimers.has(key)) return;

  const warnTimeout = setTimeout(async () => {
    try {
      const latest = await newState.guild.members.fetch(member.id).catch(() => null);
      if (!latest?.voice.channelId || !isCameraRequiredChannel(latest.voice.channel?.name) || latest.voice.selfVideo) return;

      const warnMsg = `⚠️ <@${member.id}> **Camera Warning:** Your camera has been off for **10 minutes** in **${channelName}**. Please turn it on within **5 minutes** or you will be disconnected.`;
      if (latest.voice.channel?.isSendable()) {
        await latest.voice.channel.send(warnMsg).catch(() => null);
      }
      await member.send(warnMsg).catch(() => null);
    } catch (err) {
      console.error("Camera warning error:", err);
    }
  }, WARN_MS);

  const kickTimeout = setTimeout(async () => {
    camOffTimers.delete(key);
    try {
      const latest = await newState.guild.members.fetch(member.id).catch(() => null);
      if (!latest?.voice.channelId || !isCameraRequiredChannel(latest.voice.channel?.name) || latest.voice.selfVideo) return;

      await latest.voice.disconnect("Camera off for 15 minutes").catch(console.error);
      await member.send(
        `🚫 You were disconnected from **${channelName}** because your camera was off for **15 minutes**.`
      ).catch(() => null);
    } catch (err) {
      console.error("Camera kick error:", err);
    }
  }, KICK_MS);

  camOffTimers.set(key, { warnTimeout, kickTimeout });
}

export function registerCameraRuleEvent(client: Client) {
  client.on(Events.VoiceStateUpdate, async (_oldState: VoiceState, newState: VoiceState) => {
    try {
      handleCameraRule(newState);
    } catch (error) {
      console.error("Error in Ivy CameraRule handler:", error);
    }
  });
}

export function registerVoiceStateUpdateEvent(client: Client) {
  client.on(Events.VoiceStateUpdate, async (oldState: VoiceState, newState: VoiceState) => {
    try {
      await handleVoiceStateUpdate(oldState, newState, client);
    } catch (error) {
      console.error("Error in VoiceStateUpdate handler:", error);
    }
  });
}
