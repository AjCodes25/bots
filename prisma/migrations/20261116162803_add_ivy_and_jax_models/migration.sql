-- CreateTable
CREATE TABLE "ChannelInstruction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "channelName" TEXT NOT NULL,
    "templateType" TEXT NOT NULL,
    "instructionText" TEXT NOT NULL,
    "pinnedMessageId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ChannelInstruction_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TemplateChannel" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "channelName" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "requiredKeywords" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TemplateChannel_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MemberBirthday" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "birthMonth" INTEGER NOT NULL,
    "birthDay" INTEGER NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "lastAnnouncedYear" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CommunityEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "eventTime" DATETIME NOT NULL,
    "channelId" TEXT,
    "createdBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CommunityEvent_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EventRSVP" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eventId" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ATTENDING',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventRSVP_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CommunityEvent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ModLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "moderatorId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModLog_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AmbiencePlaylist" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AmbienceTrack" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "playlistId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "durationSeconds" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AmbienceTrack_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "AmbiencePlaylist" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_GuildSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "welcomeEnabled" BOOLEAN NOT NULL DEFAULT true,
    "welcomeChannel" TEXT,
    "welcomeMessage" TEXT,
    "welcomeRoleId" TEXT,
    "welcomeEmbedColor" TEXT NOT NULL DEFAULT '#5865F2',
    "goodbyeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "goodbyeChannel" TEXT,
    "goodbyeMessage" TEXT,
    "antiSpamEnabled" BOOLEAN NOT NULL DEFAULT true,
    "maxDuplicates" INTEGER NOT NULL DEFAULT 3,
    "maxMessagesPerWindow" INTEGER NOT NULL DEFAULT 5,
    "spamWindowSeconds" INTEGER NOT NULL DEFAULT 5,
    "maxMentions" INTEGER NOT NULL DEFAULT 5,
    "blockInvites" BOOLEAN NOT NULL DEFAULT true,
    "spamAction" TEXT NOT NULL DEFAULT 'timeout',
    "timeoutDurationMinutes" INTEGER NOT NULL DEFAULT 5,
    "logChannelId" TEXT,
    "moderatorRoleIds" TEXT,
    "productivityChannelId" TEXT,
    "celebrationChannelId" TEXT,
    "nightCheckinChannelId" TEXT,
    "weeklyGoalsChannelId" TEXT,
    "rulesChannelId" TEXT,
    "introductionsChannelId" TEXT,
    "musicChannelId" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "quietRoomChannelIds" TEXT,
    "quietRoomRequireTimer" BOOLEAN NOT NULL DEFAULT true,
    "quietRoomTimerGracePeriodSeconds" INTEGER NOT NULL DEFAULT 120,
    "quietRoomRequireCamera" BOOLEAN NOT NULL DEFAULT false,
    "quietRoomCameraGracePeriodSeconds" INTEGER NOT NULL DEFAULT 60,
    "quietRoomBypassRoleIds" TEXT,
    "activeDayMinTasks" INTEGER NOT NULL DEFAULT 1,
    "activeDayMinMinutes" INTEGER NOT NULL DEFAULT 0,
    "musicIdleDisconnectSeconds" INTEGER NOT NULL DEFAULT 300,
    "musicDefaultVolume" INTEGER NOT NULL DEFAULT 70,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_GuildSettings" ("activeDayMinMinutes", "activeDayMinTasks", "antiSpamEnabled", "blockInvites", "celebrationChannelId", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "logChannelId", "maxDuplicates", "maxMentions", "maxMessagesPerWindow", "nightCheckinChannelId", "productivityChannelId", "quietRoomBypassRoleIds", "quietRoomCameraGracePeriodSeconds", "quietRoomChannelIds", "quietRoomRequireCamera", "quietRoomRequireTimer", "quietRoomTimerGracePeriodSeconds", "spamAction", "spamWindowSeconds", "timeoutDurationMinutes", "timezone", "updatedAt", "weeklyGoalsChannelId", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId") SELECT "activeDayMinMinutes", "activeDayMinTasks", "antiSpamEnabled", "blockInvites", "celebrationChannelId", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "logChannelId", "maxDuplicates", "maxMentions", "maxMessagesPerWindow", "nightCheckinChannelId", "productivityChannelId", "quietRoomBypassRoleIds", "quietRoomCameraGracePeriodSeconds", "quietRoomChannelIds", "quietRoomRequireCamera", "quietRoomRequireTimer", "quietRoomTimerGracePeriodSeconds", "spamAction", "spamWindowSeconds", "timeoutDurationMinutes", "timezone", "updatedAt", "weeklyGoalsChannelId", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId" FROM "GuildSettings";
DROP TABLE "GuildSettings";
ALTER TABLE "new_GuildSettings" RENAME TO "GuildSettings";
CREATE UNIQUE INDEX "GuildSettings_guildId_key" ON "GuildSettings"("guildId");
CREATE TABLE "new_Warning" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rule" TEXT,
    "reason" TEXT NOT NULL,
    "actionTaken" TEXT NOT NULL,
    "channelId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'SYSTEM',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Warning_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Warning" ("actionTaken", "createdAt", "guildId", "id", "reason", "userId") SELECT "actionTaken", "createdAt", "guildId", "id", "reason", "userId" FROM "Warning";
DROP TABLE "Warning";
ALTER TABLE "new_Warning" RENAME TO "Warning";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "ChannelInstruction_channelId_key" ON "ChannelInstruction"("channelId");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateChannel_channelId_key" ON "TemplateChannel"("channelId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberBirthday_userId_key" ON "MemberBirthday"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EventRSVP_eventId_userId_key" ON "EventRSVP"("eventId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "AmbiencePlaylist_name_key" ON "AmbiencePlaylist"("name");
