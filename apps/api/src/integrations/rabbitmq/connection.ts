import amqplib, { type Channel, type ChannelModel, type ConfirmChannel } from "amqplib";
import { getEnv } from "../../config/env";
import { logger } from "../../utils/logger";
import {
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_ROUTING_KEY,
  QUEUES,
  ROUTING_KEYS,
} from "./topology";

let connection: ChannelModel | null = null;
let confirmChannel: ConfirmChannel | null = null;

export async function connectRabbitMQ(): Promise<{
  connection: ChannelModel;
  channel: ConfirmChannel;
}> {
  if (connection && confirmChannel) {
    return { connection, channel: confirmChannel };
  }

  const env = getEnv();
  const conn = await amqplib.connect(env.RABBITMQ_URL);
  conn.on("error", (err) => {
    logger.error("RabbitMQ connection error", { err });
  });
  conn.on("close", () => {
    logger.warn("RabbitMQ connection closed");
    connection = null;
    confirmChannel = null;
  });

  const ch = await conn.createConfirmChannel();
  await setupTopology(ch, env.RABBITMQ_EXCHANGE);

  connection = conn;
  confirmChannel = ch;
  logger.info("RabbitMQ connected and topology asserted", {
    exchange: env.RABBITMQ_EXCHANGE,
  });
  return { connection: conn, channel: ch };
}

export async function setupTopology(channel: Channel, exchange: string): Promise<void> {
  await channel.assertExchange(DEAD_LETTER_EXCHANGE, "direct", { durable: true });
  await channel.assertQueue(QUEUES.DEAD_LETTER, { durable: true });
  await channel.bindQueue(
    QUEUES.DEAD_LETTER,
    DEAD_LETTER_EXCHANGE,
    DEAD_LETTER_ROUTING_KEY
  );

  await channel.assertExchange(exchange, "topic", { durable: true });

  const bindings: Array<{ queue: string; routingKey: string }> = [
    { queue: QUEUES.NDR_EVENTS, routingKey: ROUTING_KEYS.NDR_CREATED },
    { queue: QUEUES.CONVERSATION_START, routingKey: ROUTING_KEYS.CONVERSATION_START },
    { queue: QUEUES.CONVERSATION_REMINDERS, routingKey: ROUTING_KEYS.CONVERSATION_REMINDER },
    { queue: QUEUES.TMS_WRITEBACK, routingKey: ROUTING_KEYS.TMS_WRITEBACK },
    { queue: QUEUES.TMS_RETRY, routingKey: ROUTING_KEYS.TMS_RETRY },
    { queue: QUEUES.NOTIFICATIONS, routingKey: ROUTING_KEYS.NOTIFICATION_SEND },
  ];

  for (const { queue, routingKey } of bindings) {
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": DEAD_LETTER_EXCHANGE,
        "x-dead-letter-routing-key": DEAD_LETTER_ROUTING_KEY,
      },
    });
    await channel.bindQueue(queue, exchange, routingKey);
  }
}

export async function publishWithConfirm(
  routingKey: string,
  payload: Record<string, unknown>,
  options?: { messageId?: string; headers?: Record<string, unknown> }
): Promise<void> {
  const { channel } = await connectRabbitMQ();
  const exchange = getEnv().RABBITMQ_EXCHANGE;
  const body = Buffer.from(JSON.stringify(payload));

  await new Promise<void>((resolve, reject) => {
    channel.publish(
      exchange,
      routingKey,
      body,
      {
        persistent: true,
        contentType: "application/json",
        messageId: options?.messageId,
        timestamp: Math.floor(Date.now() / 1000),
        headers: options?.headers,
      },
      (err) => {
        if (err) return reject(err);
        resolve();
      }
    );
  });
}

export async function closeRabbitMQ(): Promise<void> {
  try {
    if (confirmChannel) {
      await confirmChannel.close();
      confirmChannel = null;
    }
    if (connection) {
      await connection.close();
      connection = null;
    }
  } catch (err) {
    logger.warn("Error closing RabbitMQ connection", { err });
  }
}
