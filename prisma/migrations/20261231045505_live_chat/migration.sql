-- CreateEnum
CREATE TYPE "SupportChatMode" AS ENUM ('ASSISTANT', 'TEAM');

-- CreateEnum
CREATE TYPE "SupportChatStatus" AS ENUM ('ASSISTANT_ONLY', 'WAITING', 'ANSWERED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "SupportSender" AS ENUM ('CUSTOMER', 'ASSISTANT', 'STAFF');

-- CreateTable
CREATE TABLE "SupportChat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "SupportChatMode" NOT NULL DEFAULT 'ASSISTANT',
    "status" "SupportChatStatus" NOT NULL DEFAULT 'ASSISTANT_ONLY',
    "customerName" TEXT,
    "assistantName" TEXT,
    "question" TEXT,
    "waitingSince" TIMESTAMP(3),
    "customerReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clearedAt" TIMESTAMP(3),
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "sender" "SupportSender" NOT NULL,
    "staffId" TEXT,
    "content" TEXT NOT NULL,
    "parts" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupportChat_userId_key" ON "SupportChat"("userId");

-- CreateIndex
CREATE INDEX "SupportChat_status_lastMessageAt_idx" ON "SupportChat"("status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "SupportMessage_chatId_createdAt_idx" ON "SupportMessage"("chatId", "createdAt");

-- AddForeignKey
ALTER TABLE "SupportChat" ADD CONSTRAINT "SupportChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "SupportChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
