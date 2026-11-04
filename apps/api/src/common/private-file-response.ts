import { ServiceUnavailableException, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ResourceBulkhead } from './resource-bulkhead.js';

// Retain admission until HTTP completion so slow clients cannot retain unbounded verified buffers.
const deliveries = new ResourceBulkhead(4, 16, 3000);

/** Cancel private Storage work when the authenticated HTTP caller goes away. */
export async function privateFileResponse(
  request: Request,
  response: Response,
  read: (signal: AbortSignal) => Promise<{ buffer: Buffer; mimeType: string }>,
) {
  const controller = new AbortController();
  let release: (() => void) | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    clearTimeout(deadline);
    request.off('aborted', abort);
    response.off('close', abort);
    response.off('finish', cleanup);
    release?.();
    release = undefined;
  };
  const abort = () => {
    controller.abort();
    cleanup();
  };
  request.once('aborted', abort);
  response.once('close', abort);
  response.once('finish', cleanup);
  if (request.aborted || response.destroyed) abort();
  try {
    try {
      release = await deliveries.acquire(controller.signal);
    } catch {
      throw new ServiceUnavailableException(
        'Private file delivery is at capacity',
      );
    }
    if (controller.signal.aborted)
      throw new Error('Private file request aborted');
    deadline = setTimeout(() => {
      abort();
      response.destroy();
    }, 120_000);
    deadline.unref();
    const file = await read(controller.signal);
    if (controller.signal.aborted)
      throw new Error('Private file request aborted');
    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: 'inline',
      length: file.buffer.length,
    });
  } catch (error) {
    cleanup();
    throw error;
  }
}
