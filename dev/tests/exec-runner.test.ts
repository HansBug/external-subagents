import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

const execaMock = vi.hoisted(() => vi.fn());

vi.mock('execa', () => ({
  execa: execaMock,
}));

import { runExec } from '../src/lib/exec-runner.ts';

function mockExecaStdout(lines: object[]) {
  const stdout = lines.map((line) => JSON.stringify(line)).join('\n');
  execaMock.mockReturnValueOnce({
    stdout: Readable.from([]),
    then: (resolve: (value: { stdout: string }) => void) => resolve({ stdout }),
  });
}

describe('runExec', () => {
  beforeEach(() => {
    execaMock.mockReset();
  });

  it('passes workingDir as process cwd', async () => {
    const workDir = await mkdtemp(path.join(os.tmpdir(), 'codex-subagent-cwd-'));
    mockExecaStdout([
      { type: 'thread.started', thread_id: 'thread-123' },
      {
        type: 'item.completed',
        item: { id: 'msg-1', type: 'agent_message', text: 'Done' },
      },
      { type: 'turn.completed' },
    ]);

    await runExec({
      promptBody: 'Do work',
      permissions: 'read-only',
      workingDir: workDir,
    });

    expect(execaMock).toHaveBeenCalledWith(
      'codex',
      expect.any(Array),
      expect.objectContaining({ cwd: workDir })
    );
  });

  it('writes outputLastPath from parsed text for non-Codex backends', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'codex-subagent-output-last-'));
    const outputLastPath = path.join(root, 'nested', 'last.txt');
    mockExecaStdout([
      { type: 'system', subtype: 'init', session_id: 'claude-session-123' },
      {
        type: 'assistant',
        message: {
          id: 'msg-1',
          role: 'assistant',
          content: [{ type: 'text', text: 'Claude final answer' }],
        },
      },
      { type: 'result', subtype: 'success' },
    ]);

    const previous = process.env.CODEX_SUBAGENT_ENABLE_CLAUDE;
    process.env.CODEX_SUBAGENT_ENABLE_CLAUDE = '1';
    try {
      await runExec({
        backend: 'claude',
        promptBody: 'Do work',
        permissions: 'read-only',
        outputLastPath,
      });
    } finally {
      if (previous === undefined) {
        delete process.env.CODEX_SUBAGENT_ENABLE_CLAUDE;
      } else {
        process.env.CODEX_SUBAGENT_ENABLE_CLAUDE = previous;
      }
    }

    expect(await readFile(outputLastPath, 'utf8')).toBe('Claude final answer');
  });
});
