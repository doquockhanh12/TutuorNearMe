import { Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';

const logger = new Logger('LessonRead');

/** Only for side-effect-free reads. Start a new transaction including authorization. */
export async function retryLessonRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'P2028') throw error;
    logger.warn({ diagnostic: 'LESSON_READ_RETRY', databaseCode: 'P2028' });
    // Stagger the parallel requests made when opening a lesson on a slow connection.
    await delay(75 + Math.floor(Math.random() * 125));
    return read();
  }
}
