import { Events, type Client, type VoiceState } from "discord.js";
import { handleVoiceStateUpdate } from "../bots/enzo/modules/quietRoomService.js";

export function registerVoiceStateUpdateEvent(client: Client) {
  client.on(Events.VoiceStateUpdate, async (oldState: VoiceState, newState: VoiceState) => {
    try {
      await handleVoiceStateUpdate(oldState, newState, client);
    } catch (error) {
      console.error("Error in VoiceStateUpdate handler:", error);
    }
  });
}
