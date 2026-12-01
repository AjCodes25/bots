import { Client, Events } from "discord.js";
import { handleMemberJoin } from "../modules/welcome/welcomeService.js";

export function registerGuildMemberAddEvent(client: Client) {
  client.on(Events.GuildMemberAdd, async member => {
    await handleMemberJoin(member);
  });
}

