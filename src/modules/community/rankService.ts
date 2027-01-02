import { type Client, type Guild, type GuildMember, PermissionsBitField } from "discord.js";
import { prisma } from "../../database/prisma.js";

export interface RankTier {
  level: number;
  name: string;
  emoji: string;
  color: number;
}

export const RANK_TIERS: RankTier[] = [
  { level: 1, name: "Initiate", emoji: "🧬", color: 0x64748b },
  { level: 5, name: "Pathfinder", emoji: "🧭", color: 0x22c55e },
  { level: 10, name: "Trailblazer", emoji: "🔥", color: 0xf97316 },
  { level: 15, name: "Adventurer", emoji: "🏹", color: 0x10b981 },
  { level: 20, name: "Gladiator", emoji: "⚔️", color: 0xef4444 },
  { level: 30, name: "Knight", emoji: "♞", color: 0x3b82f6 },
  { level: 40, name: "Champion", emoji: "🪽", color: 0xa855f7 },
  { level: 50, name: "Conqueror", emoji: "🏴‍☠️", color: 0xec4899 },
  { level: 75, name: "Titan", emoji: "🗿", color: 0xf59e0b },
  { level: 100, name: "Eternal", emoji: "♾️", color: 0x06b6d4 }
];

export function formatRankRoleName(tier: RankTier): string {
  return `${tier.emoji} ${tier.name}`;
}

/**
 * 1 Level = 60 minutes (1 hour) of focus time.
 */
export function calculateLevelFromSeconds(totalFocusSeconds: number): number {
  return Math.floor(Math.max(0, totalFocusSeconds) / 3600);
}

export function getRankForLevel(level: number): RankTier | null {
  let matched: RankTier | null = null;
  for (const tier of RANK_TIERS) {
    if (level >= tier.level) {
      matched = tier;
    }
  }
  return matched;
}

export async function getUserTotalFocusSeconds(userId: string): Promise<number> {
  const [profile, completedAgg] = await Promise.all([
    prisma.userProfile.findUnique({
      where: { userId },
      select: { totalFocusMinutes: true }
    }),
    prisma.timerSession.aggregate({
      where: {
        userId,
        status: "COMPLETED",
        sessionType: { notIn: ["SHORT_BREAK", "LONG_BREAK"] }
      },
      _sum: { accumulatedSeconds: true }
    })
  ]);

  const profileSec = (profile?.totalFocusMinutes ?? 0) * 60;
  const sessionSec = completedAgg._sum.accumulatedSeconds ?? 0;
  return Math.max(profileSec, sessionSec);
}

export async function getAllUsersTotalFocusSeconds(userIds: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (userIds.length === 0) return result;

  const [profiles, sessionSums] = await Promise.all([
    prisma.userProfile.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, totalFocusMinutes: true }
    }),
    prisma.timerSession.groupBy({
      by: ["userId"],
      where: {
        userId: { in: userIds },
        status: "COMPLETED",
        sessionType: { notIn: ["SHORT_BREAK", "LONG_BREAK"] }
      },
      _sum: { accumulatedSeconds: true }
    })
  ]);

  for (const p of profiles) {
    result.set(p.userId, Math.max(0, p.totalFocusMinutes * 60));
  }
  for (const s of sessionSums) {
    const prev = result.get(s.userId) ?? 0;
    result.set(s.userId, Math.max(prev, s._sum.accumulatedSeconds ?? 0));
  }
  return result;
}

const RANK_SUFFIX_REGEX = new RegExp(
  `(?:\\s*\\|\\s*(?:${RANK_TIERS.map(t => `${t.emoji}\\s*${t.name}`).join("|")})|\\s+(?:${RANK_TIERS.map(t => t.emoji).join("|")}))\\s*$`,
  "u"
);

function buildRankedNickname(member: GuildMember, tier: RankTier | null): string | null {
  const currentDisplay = member.nickname ?? member.user.globalName ?? member.user.username;
  const baseName = currentDisplay.replace(RANK_SUFFIX_REGEX, "").trim() || member.user.username;

  if (!tier) {
    // No rank yet: restore base name only if they previously had a rank suffix
    return member.nickname && RANK_SUFFIX_REGEX.test(member.nickname) ? baseName.slice(0, 32) : null;
  }

  const suffix = ` ${tier.emoji}`;
  const maxBaseLen = Math.max(1, 32 - suffix.length);
  const trimmedBase = baseName.slice(0, maxBaseLen).trimEnd();
  const nextNick = `${trimmedBase}${suffix}`.slice(0, 32);

  return member.nickname === nextNick ? null : nextNick;
}

async function ensureRankRoles(guild: Guild): Promise<Map<string, string>> {
  await guild.roles.fetch().catch(() => null);
  const roleIdByTierName = new Map<string, string>();

  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    return roleIdByTierName;
  }

  for (const tier of RANK_TIERS) {
    const roleName = formatRankRoleName(tier);
    let role = guild.roles.cache.find(
      r => r.name === roleName || r.name.toLowerCase() === tier.name.toLowerCase()
    );
    if (!role) {
      role = await guild.roles
        .create({
          name: roleName,
          color: tier.color,
          mentionable: false,
          reason: `Bizzies Focus Rank Role (Level ${tier.level})`
        })
        .catch(() => undefined);
    }
    if (role) {
      roleIdByTierName.set(tier.name, role.id);
    }
  }

  return roleIdByTierName;
}

export async function syncMemberRankInGuild(
  guild: Guild,
  userId: string,
  roleIdByTierName?: Map<string, string>,
  totalSecondsOverride?: number
): Promise<void> {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member || member.user.bot) return;

  const totalSec = totalSecondsOverride ?? (await getUserTotalFocusSeconds(userId));
  const level = calculateLevelFromSeconds(totalSec);
  const tier = getRankForLevel(level);

  // 1. Update Rank Role
  const rolesMap = roleIdByTierName ?? (await ensureRankRoles(guild));
  if (rolesMap.size > 0) {
    const targetRoleId = tier ? rolesMap.get(tier.name) : undefined;
    const allRankRoleIds = new Set(rolesMap.values());
    const rolesToRemove = member.roles.cache
      .filter(r => allRankRoleIds.has(r.id) && r.id !== targetRoleId)
      .map(r => r.id);

    if (rolesToRemove.length > 0) {
      await member.roles.remove(rolesToRemove, "Rank updated").catch(() => null);
    }
    if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
      await member.roles.add(targetRoleId, `Reached Level ${level} (${tier!.name})`).catch(() => null);
    }
  }

  // 2. Update Nickname Suffix ("Name | 🛡️ Knight") when bot has permission
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (
    me &&
    me.permissions.has(PermissionsBitField.Flags.ManageNicknames) &&
    member.id !== guild.ownerId &&
    member.manageable
  ) {
    const nextNick = buildRankedNickname(member, tier);
    if (nextNick !== null) {
      await member.setNickname(nextNick, "Sync focus rank badge").catch(() => null);
    }
  }
}

export async function syncUserRankAcrossGuilds(client: Client, userId: string): Promise<void> {
  const totalSec = await getUserTotalFocusSeconds(userId);
  for (const guild of client.guilds.cache.values()) {
    await syncMemberRankInGuild(guild, userId, undefined, totalSec).catch(() => null);
  }
}

export async function syncAllRanksInGuilds(client: Client): Promise<void> {
  const profiles = await prisma.userProfile.findMany({
    select: { userId: true }
  });
  const userIds = profiles.map(p => p.userId);
  if (userIds.length === 0) return;

  const totalsMap = await getAllUsersTotalFocusSeconds(userIds);

  for (const guild of client.guilds.cache.values()) {
    const rolesMap = await ensureRankRoles(guild);
    for (const uid of userIds) {
      const sec = totalsMap.get(uid) ?? 0;
      await syncMemberRankInGuild(guild, uid, rolesMap, sec).catch(() => null);
    }
  }
}

export function initRankSyncScheduler(client: Client): void {
  void syncAllRanksInGuilds(client).catch(console.error);
  setInterval(() => {
    void syncAllRanksInGuilds(client).catch(console.error);
  }, 10 * 60 * 1000);
  console.log("🎖️ Focus Rank Sync Scheduler initialized (10 tiers, Lv 1–100).");
}
