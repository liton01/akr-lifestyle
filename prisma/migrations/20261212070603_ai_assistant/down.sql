-- Manual rollback for 20261212070603_ai_assistant (Prisma does not run this file).
-- Drops only the AI assistant tables and types; no business table is touched.
-- Run with: psql "$DATABASE_URL" -f down.sql, then delete this migration folder and its row in _prisma_migrations.

-- DropForeignKey
ALTER TABLE "public"."AiConversation" DROP CONSTRAINT "AiConversation_userId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiMessage" DROP CONSTRAINT "AiMessage_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiToolExecution" DROP CONSTRAINT "AiToolExecution_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiToolExecution" DROP CONSTRAINT "AiToolExecution_messageId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiToolExecution" DROP CONSTRAINT "AiToolExecution_userId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiActionApproval" DROP CONSTRAINT "AiActionApproval_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiActionApproval" DROP CONSTRAINT "AiActionApproval_toolExecutionId_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiActionApproval" DROP CONSTRAINT "AiActionApproval_requestedById_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiActionApproval" DROP CONSTRAINT "AiActionApproval_decidedById_fkey";

-- DropForeignKey
ALTER TABLE "public"."AiUserPreference" DROP CONSTRAINT "AiUserPreference_userId_fkey";

-- DropTable
DROP TABLE "public"."AiConversation";

-- DropTable
DROP TABLE "public"."AiMessage";

-- DropTable
DROP TABLE "public"."AiToolExecution";

-- DropTable
DROP TABLE "public"."AiActionApproval";

-- DropTable
DROP TABLE "public"."AiUserPreference";

-- DropEnum
DROP TYPE "public"."AiMessageRole";

-- DropEnum
DROP TYPE "public"."AiToolExecutionStatus";

-- DropEnum
DROP TYPE "public"."AiApprovalStatus";

-- DropEnum
DROP TYPE "public"."AiLanguage";

