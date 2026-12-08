import "dotenv/config";
import { REST, Routes } from "discord.js";
import {
  commands,
  enzoCommands,
  ivyCommands,
  jaxCommands,
  coreCommands
} from "./commands/index.js";

const guildId = process.env.GUILD_ID;
if (!guildId) {
  throw new Error("Missing GUILD_ID in .env");
}

const enzoToken = process.env.ENZO_TOKEN || process.env.DISCORD_TOKEN;
const enzoClientId = process.env.ENZO_CLIENT_ID || process.env.CLIENT_ID;

const ivyToken = process.env.IVY_TOKEN;
const ivyClientId = process.env.IVY_CLIENT_ID;

const jaxToken: string | undefined = undefined; // Disabled for now
const jaxClientId: string | undefined = undefined;

async function deployToClient(token: string, clientId: string, botName: string, botCommands: any[]): Promise<boolean> {
  try {
    const rest = new REST({ version: "10" }).setToken(token);
    // Deduplicate by command name
    const uniqueCommands = Array.from(
      new Map(botCommands.map(c => [c.data.name, c])).values()
    );
    console.log(`📡 Registering ${uniqueCommands.length} commands for ${botName} (ID: ${clientId})...`);

    await rest.put(
      Routes.applicationGuildCommands(clientId, guildId!),
      { body: uniqueCommands.map(c => c.data.toJSON()) }
    );

    console.log(`✅ ${botName} commands registered successfully!`);
    return true;
  } catch (error: any) {
    console.error(`❌ ${botName} command registration failed: ${error.message}`);
    return false;
  }
}

async function deployAllCommands() {
  console.log("==========================================");
  console.log("🚀 Bizzies Slash Commands Deployment");
  console.log("==========================================");

  let enzoSuccess = false;
  let ivySuccess = false;
  let jaxSuccess = false;

  if (enzoToken && enzoClientId) {
    enzoSuccess = await deployToClient(enzoToken, enzoClientId, "Bot 01: Enzo (Productivity)", [...coreCommands, ...enzoCommands]);
  } else {
    console.log("⚠️ Bot 01 (Enzo): Missing ENZO_TOKEN or ENZO_CLIENT_ID in .env");
  }

  if (ivyToken && ivyClientId) {
    ivySuccess = await deployToClient(ivyToken, ivyClientId, "Bot 02: Ivy (Moderation & Community)", [...coreCommands, ...ivyCommands]);
  } else {
    console.log("ℹ️ Bot 02 (Ivy): Not configured in .env (skipping)");
  }

  if (jaxToken && jaxClientId) {
    jaxSuccess = await deployToClient(jaxToken, jaxClientId, "Bot 03: Jax (Focus Music)", [...coreCommands, ...jaxCommands]);
  } else {
    console.log("ℹ️ Bot 03 (Jax): Not configured in .env (skipping)");
  }

  console.log("==========================================");
  console.log("Deployment Summary:");
  console.log(`• Enzo: ${enzoSuccess ? "✅ Registered" : "❌ Needs Valid Token"}`);
  console.log(`• Ivy:  ${ivySuccess ? "✅ Registered" : "❌ Skipped / Check Token"}`);
  console.log(`• Jax:  ${jaxSuccess ? "✅ Registered" : "❌ Skipped / Check Token"}`);
  console.log("==========================================");
}

deployAllCommands();
