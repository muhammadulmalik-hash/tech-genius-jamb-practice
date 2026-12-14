-- Chatroom push throttle: last chat push per device.
ALTER TABLE "PushSubscription" ADD COLUMN IF NOT EXISTS "lastChatPushAt" TIMESTAMP(3);
