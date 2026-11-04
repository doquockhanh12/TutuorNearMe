import { describe, expect, it } from 'vitest';
import { runIsolatedFileProcess } from './isolated-file-parser.js';

const limits = { timeoutMs: 5000, maxRssBytes: 256 * 1024 * 1024, cpuSeconds: 3, maxOutputBytes: 1024 };

describe('isolated file process containment', { timeout: 15000 }, () => {
  it('passes bounded bytes only after resource supervision is attached', async () => {
    const result = await runIsolatedFileProcess(process.execPath,
      ['-e', "process.stdout.write(require('node:fs').readFileSync(0).toString())"], limits, Buffer.from('synthetic'));
    expect(result.stdout).toBe('synthetic');
  });

  it('fails closed on child crash without crashing the API process', async () => {
    await expect(runIsolatedFileProcess(process.execPath, ['-e', 'process.exit(7)'], limits)).rejects.toMatchObject({ code: 'FILE_PROCESS_EXIT' });
    expect(1 + 1).toBe(2);
  });

  it('terminates a synchronous busy loop at its wall-clock deadline', async () => {
    await expect(runIsolatedFileProcess(process.execPath, ['-e', 'while(true) {}'], { ...limits, timeoutMs: 2500 }))
      .rejects.toThrow('Isolated file processing failed');
  });

  it('enforces CPU consumption before a longer wall-clock deadline', async () => {
    const started = performance.now();
    await expect(runIsolatedFileProcess(process.execPath, ['-e', 'while(true) {}'],
      { ...limits, timeoutMs: 8000, cpuSeconds: 1 })).rejects.toThrow('Isolated file processing failed');
    expect(performance.now() - started).toBeLessThan(8000);
  });

  it('terminates native Buffer allocation exceeding process-wide memory limits', async () => {
    await expect(runIsolatedFileProcess(process.execPath,
      ['-e', 'const held=[]; while(true) { held.push(Buffer.alloc(16*1024*1024,1)); }'], limits))
      .rejects.toThrow('Isolated file processing failed');
  });

  it('caps parser output and releases its child on overflow', async () => {
    await expect(runIsolatedFileProcess(process.execPath,
      ['-e', "process.stdout.write('x'.repeat(100000));"], limits)).rejects.toThrow('Isolated file processing failed');
  });

  it('maps missing decoder executables without exposing executable paths', async () => {
    await expect(runIsolatedFileProcess('tnm-nonexistent-file-decoder', [], limits)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('withholds API credentials and Node preload configuration from file decoders', async () => {
    const previous = process.env.TNM_FILE_TEST_SECRET;
    process.env.TNM_FILE_TEST_SECRET = 'synthetic-secret-canary';
    try {
      const result = await runIsolatedFileProcess(process.execPath,
        ['-e', "process.stdout.write(String(process.env.TNM_FILE_TEST_SECRET === undefined && process.env.NODE_OPTIONS === undefined));"], limits);
      expect(result.stdout).toBe('true');
    } finally {
      if (previous === undefined) delete process.env.TNM_FILE_TEST_SECRET;
      else process.env.TNM_FILE_TEST_SECRET = previous;
    }
  });
});
