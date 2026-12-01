import { Client, Events } from "discord.js";
import { handleMemberLeave } from "../modules/welcome/welcomeService.js";

export function registerGuildMemberRemoveEvent(client: Client) {
  client.on(Events.GuildMemberRemove, async member => {
    await handleMemberLeave(member);
  });
}

