export const QUEUES = {
  NDR_EVENTS: "ndr.events",
  CONVERSATION_START: "conversation.start",
  CONVERSATION_REMINDERS: "conversation.reminders",
  TMS_WRITEBACK: "tms.writeback",
  TMS_RETRY: "tms.retry",
  NOTIFICATIONS: "notifications",
  DEAD_LETTER: "dead-letter.queue",
} as const;

export const ROUTING_KEYS = {
  NDR_CREATED: "ndr.created",
  CONVERSATION_START: "conversation.start",
  CONVERSATION_REMINDER: "conversation.reminder",
  TMS_WRITEBACK: "tms.writeback",
  TMS_RETRY: "tms.retry",
  NOTIFICATION_SEND: "notification.send",
} as const;

export const DEAD_LETTER_EXCHANGE = "dellivery.dlx";
export const DEAD_LETTER_ROUTING_KEY = "dead-letter";
