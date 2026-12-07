import { Client, Events, ActivityType } from "discord.js";

export function registerReadyEvent(client: Client) {
  client.once(Events.ClientReady, readyClient => {
    console.log("==========================================");
    console.log(`🚀 Bizzies Bot Online: ${readyClient.user.tag}`);
    console.log(`Bot Application ID: ${readyClient.user.id}`);
    console.log("==========================================");

    readyClient.user.setActivity("Bizzies | /dashboard", {
      type: ActivityType.Watching
    });
  });
}
