-- CreateTable
CREATE TABLE "TimerSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "guildId" TEXT,
    "channelId" TEXT,
    "taskId" INTEGER,
    "sessionType" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "targetDurationSeconds" INTEGER,
    "accumulatedSeconds" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastResumedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TimerSession_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildSettings" ("guildId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TimerSession_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MilestoneRecord" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "milestoneKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "achievedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MilestoneRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserProfile" ("userId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_DailyCheckin" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "topPriorities" TEXT,
    "completedSummary" TEXT,
    "incompleteReasons" TEXT,
    "notes" TEXT,
    "trackedHours" REAL,
    "isPublicShared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_DailyCheckin" ("completedSummary", "createdAt", "date", "id", "incompleteReasons", "notes", "topPriorities", "type", "userId") SELECT "completedSummary", "createdAt", "date", "id", "incompleteReasons", "notes", "topPriorities", "type", "userId" FROM "DailyCheckin";
DROP TABLE "DailyCheckin";
ALTER TABLE "new_DailyCheckin" RENAME TO "DailyCheckin";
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
    "productivityChannelId" TEXT,
    "celebrationChannelId" TEXT,
    "nightCheckinChannelId" TEXT,
    "weeklyGoalsChannelId" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "quietRoomChannelIds" TEXT,
    "quietRoomRequireTimer" BOOLEAN NOT NULL DEFAULT true,
    "quietRoomTimerGracePeriodSeconds" INTEGER NOT NULL DEFAULT 120,
    "quietRoomRequireCamera" BOOLEAN NOT NULL DEFAULT false,
    "quietRoomCameraGracePeriodSeconds" INTEGER NOT NULL DEFAULT 60,
    "quietRoomBypassRoleIds" TEXT,
    "activeDayMinTasks" INTEGER NOT NULL DEFAULT 1,
    "activeDayMinMinutes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_GuildSettings" ("antiSpamEnabled", "blockInvites", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "logChannelId", "maxDuplicates", "maxMentions", "maxMessagesPerWindow", "productivityChannelId", "spamAction", "spamWindowSeconds", "timeoutDurationMinutes", "timezone", "updatedAt", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId") SELECT "antiSpamEnabled", "blockInvites", "createdAt", "goodbyeChannel", "goodbyeEnabled", "goodbyeMessage", "guildId", "id", "logChannelId", "maxDuplicates", "maxMentions", "maxMessagesPerWindow", "productivityChannelId", "spamAction", "spamWindowSeconds", "timeoutDurationMinutes", "timezone", "updatedAt", "welcomeChannel", "welcomeEmbedColor", "welcomeEnabled", "welcomeMessage", "welcomeRoleId" FROM "GuildSettings";
DROP TABLE "GuildSettings";
ALTER TABLE "new_GuildSettings" RENAME TO "GuildSettings";
CREATE UNIQUE INDEX "GuildSettings_guildId_key" ON "GuildSettings"("guildId");
CREATE TABLE "new_Task" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "guildId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'Medium',
    "category" TEXT NOT NULL DEFAULT 'General',
    "estimatedMinutes" INTEGER,
    "actualDurationSeconds" INTEGER NOT NULL DEFAULT 0,
    "deadline" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "completedAt" DATETIME,
    "completedOnTime" BOOLEAN,
    "rescheduledCount" INTEGER NOT NULL DEFAULT 0,
    "reminded24h" BOOLEAN NOT NULL DEFAULT false,
    "reminded3h" BOOLEAN NOT NULL DEFAULT false,
    "reminded30m" BOOLEAN NOT NULL DEFAULT false,
    "remindedOverdue" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Task" ("category", "completedAt", "completedOnTime", "createdAt", "deadline", "description", "estimatedMinutes", "guildId", "id", "priority", "reminded24h", "reminded30m", "reminded3h", "remindedOverdue", "rescheduledCount", "status", "title", "updatedAt", "userId") SELECT "category", "completedAt", "completedOnTime", "createdAt", "deadline", "description", "estimatedMinutes", "guildId", "id", "priority", "reminded24h", "reminded30m", "reminded3h", "remindedOverdue", "rescheduledCount", "status", "title", "updatedAt", "userId" FROM "Task";
DROP TABLE "Task";
ALTER TABLE "new_Task" RENAME TO "Task";
CREATE TABLE "new_UserProfile" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "dmReminders" BOOLEAN NOT NULL DEFAULT true,
    "shareOnLeaderboard" BOOLEAN NOT NULL DEFAULT true,
    "currentStreak" INTEGER NOT NULL DEFAULT 0,
    "longestStreak" INTEGER NOT NULL DEFAULT 0,
    "lastActiveDate" TEXT,
    "totalPoints" INTEGER NOT NULL DEFAULT 0,
    "totalFocusMinutes" INTEGER NOT NULL DEFAULT 0,
    "weeklyFocusMinutes" INTEGER NOT NULL DEFAULT 0,
    "accountabilityPartnerId" TEXT,
    "dailyGoal" TEXT,
    "weeklyGoal" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_UserProfile" ("accountabilityPartnerId", "createdAt", "currentStreak", "dailyGoal", "dmReminders", "id", "lastActiveDate", "longestStreak", "shareOnLeaderboard", "timezone", "totalPoints", "updatedAt", "userId", "weeklyGoal") SELECT "accountabilityPartnerId", "createdAt", "currentStreak", "dailyGoal", "dmReminders", "id", "lastActiveDate", "longestStreak", "shareOnLeaderboard", "timezone", "totalPoints", "updatedAt", "userId", "weeklyGoal" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";
CREATE UNIQUE INDEX "UserProfile_userId_key" ON "UserProfile"("userId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "MilestoneRecord_userId_milestoneKey_key" ON "MilestoneRecord"("userId", "milestoneKey");
