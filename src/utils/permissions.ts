import { type GuildMember, PermissionFlagsBits } from "discord.js";

export const MOD_MANAGER_ROLE_NAME = "mod-manager";
export const MOD_MANAGER_ROLE_ID = "1571064085435654145";
export const MOD_ROLE_ID = "1576541427507269642";

export function isModManager(member: GuildMember | null | undefined): boolean {
  if (!member) return false;

  // 1. Server Owner always has access
  if (member.id === member.guild.ownerId) return true;

  // 2. Administrator permission
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;

  // 3. mod-manager or mod role (by ID or name)
  if (member.roles.cache.has(MOD_MANAGER_ROLE_ID) || member.roles.cache.has(MOD_ROLE_ID)) return true;

  return member.roles.cache.some(r => {
    const lower = r.name.toLowerCase();
    return lower === MOD_MANAGER_ROLE_NAME.toLowerCase() ||
      lower.includes("mod-manager") ||
      lower === "mod";
  });
}

export const IVY_ACCESS_DENIED_MESSAGE =
  "⛔ **Access Denied:** Ivy Bot and its management features are strictly restricted to members with the **mod-manager** or **mod** role.";

export const IVY_COMMAND_NAMES = new Set([
  "ivy",
  "welcome",
  "mod",
  "announce",
  "instructions",
  "antispam",
  "birthday"
]);
