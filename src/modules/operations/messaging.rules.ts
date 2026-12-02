import { BadRequestException } from '@nestjs/common';

export const messageTypes = ['TEXT', 'VOICE', 'FILE'] as const;
export type MessageType = (typeof messageTypes)[number];

export function normalizeMessageType(raw?: string): MessageType {
  const value = (raw ?? 'TEXT').trim().toUpperCase();
  if (!(messageTypes as readonly string[]).includes(value)) {
    throw new BadRequestException('messageType must be TEXT, VOICE or FILE');
  }
  return value as MessageType;
}
