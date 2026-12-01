-- CreateTable
CREATE TABLE "Warning" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actionTaken" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Warning_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AntiSpamWhitelist" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AntiSpamWhitelist_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_GuildSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "welcomeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "welcomeChannel" TEXT,
    "welcomeMessage" TEXT,
    "welcomeRoleId" TEXT,
    "welcomeEmbedColor" TEXT NOT NULL DEFAULT '#5865F2',
    "goodbyeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "goodbyeChannel" TEXT,
    "goodbyeMessage" TEXT,
    "antiSpamEnabled" BOOLEAN NOT NULL DEFAULT false,
    "maxDuplicates" INTEGER NOT NULL DEFAULT 3,
    "maxMessagesPerWindow" INTEGER NOT NULL DEFAULT 5,
    "spamWindowSeconds" INTEGER NOT NULL DEFAULT 5,
    "maxMentions" INTEGER NOT NULL DEFAULT 5,
    "blockInvites" BOOLEAN NOT NULL DEFAULT true,
    "spamAction" TEXT NOT NULL DEFAULT 'timeout',
    "timeoutDurationMinutes" INTEGER NOT NULL DEFAULT 5,
    "logChannelId" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_GuildSettings" ("antiSpamEnabled", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "timezone", "updatedAt", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId") SELECT "antiSpamEnabled", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "timezone", "updatedAt", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId" FROM "GuildSettings";
DROP TABLE "GuildSettings";
ALTER TABLE "new_GuildSettings" RENAME TO "GuildSettings";
CREATE UNIQUE INDEX "GuildSettings_guildId_key" ON "GuildSettings"("guildId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "AntiSpamWhitelist_guildId_targetId_key" ON "AntiSpamWhitelist"("guildId", "targetId");
