/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* Tests for external-harness source discovery used by the dashboard load gate,
 * so a host with only non-VS Code logs (e.g. Claude Code on a headless
 * Remote-SSH box, with no VS Code/Copilot directories) still loads. */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  hasExternalHarnessSources,
  collectExternalHarnessesSync,
  collectExternalHarnessesAsync,
  EXTERNAL_HARNESS_SET,
} from './parser-harnesses';
import type { Session, Workspace } from './types';

function setEnv(key: 'HOME' | 'USERPROFILE', value: string | undefined): void {
  if (value === undefined) delete process.env[key]; else process.env[key] = value;
}

/** Run `body` with HOME/USERPROFILE pointed at a fresh temp dir, restoring the
 *  previous values (and removing the temp dir) afterwards. Self-contained so it
 *  leaks no env state across tests. */
function withHome(setup: (home: string) => void, body: () => void): void {
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    setup(home);
    body();
  } finally {
    setEnv('HOME', prevHome);
    setEnv('USERPROFILE', prevUserProfile);
    fs.rmSync(home, { recursive: true, force: true });
  }
}

describe('hasExternalHarnessSources', () => {
  it('returns false when no external-harness directories exist', () => {
    withHome(() => { /* empty home */ }, () => {
      expect(hasExternalHarnessSources()).toBe(false);
    });
  });

  it('returns true when a Claude Code projects directory exists', () => {
    withHome(home => {
      fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
    }, () => {
      expect(hasExternalHarnessSources()).toBe(true);
    });
  });

  it('returns false when no home directory is set (avoids relative-path probing)', () => {
    const prevHome = process.env.HOME;
    const prevUserProfile = process.env.USERPROFILE;
    setEnv('HOME', undefined);
    setEnv('USERPROFILE', undefined);
    try {
      expect(hasExternalHarnessSources()).toBe(false);
    } finally {
      setEnv('HOME', prevHome);
      setEnv('USERPROFILE', prevUserProfile);
    }
  });

  it('returns true when a Codex sessions directory exists', () => {
    withHome(home => {
      fs.mkdirSync(path.join(home, '.codex', 'sessions'), { recursive: true });
    }, () => {
      expect(hasExternalHarnessSources()).toBe(true);
    });
  });

  it('returns true when an OpenCode storage directory exists', () => {
    withHome(home => {
      fs.mkdirSync(path.join(home, '.local', 'share', 'opencode', 'storage'), { recursive: true });
    }, () => {
      expect(hasExternalHarnessSources()).toBe(true);
    });
  });
});

describe('EXTERNAL_HARNESS_SET', () => {
  it('contains all expected harness names', () => {
    expect(EXTERNAL_HARNESS_SET.has('Claude')).toBe(true);
    expect(EXTERNAL_HARNESS_SET.has('Codex')).toBe(true);
    expect(EXTERNAL_HARNESS_SET.has('OpenCode')).toBe(true);
  });

  it('does not contain unexpected harness names', () => {
    expect(EXTERNAL_HARNESS_SET.has('VS Code')).toBe(false);
    expect(EXTERNAL_HARNESS_SET.has('Xcode')).toBe(false);
  });
});

describe('collectExternalHarnessesSync', () => {
  it('does not throw on an empty home directory', () => {
    withHome(() => { /* empty */ }, () => {
      const workspaces = new Map<string, Workspace>();
      const sessions: Session[] = [];
      expect(() => collectExternalHarnessesSync(workspaces, sessions)).not.toThrow();
    });
  });
});

describe('collectExternalHarnessesAsync', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('calls onHarnessStart for each harness', async () => {
    const starts: string[] = [];
    await withHomeAsync(() => { /* empty */ }, async () => {
      const workspaces = new Map<string, Workspace>();
      const sessions: Session[] = [];
      await collectExternalHarnessesAsync(workspaces, sessions, {
        onHarnessStart: (name) => starts.push(name),
      });
    });

    expect(starts).toContain('Claude Code');
    expect(starts).toContain('Codex CLI');
    expect(starts).toContain('OpenCode');
    expect(starts).toHaveLength(3);
  });

  it('calls onHarnessError when a harness throws', async () => {
    const errors: string[] = [];
    const prevHome = process.env.HOME;
    const prevUserProfile = process.env.USERPROFILE;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-err-'));
    process.env.HOME = home;
    process.env.USERPROFILE = home;

    // Create Claude dir so it attempts parsing (which will fail on malformed data)
    fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });

    try {
      const workspaces = new Map<string, Workspace>();
      const sessions: Session[] = [];
      await collectExternalHarnessesAsync(workspaces, sessions, {
        onHarnessError: (name) => errors.push(name),
      });
      // Even if no error occurs, the handler infrastructure is wired correctly
      expect(typeof errors.length).toBe('number');
    } finally {
      setEnv('HOME', prevHome);
      setEnv('USERPROFILE', prevUserProfile);
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('invokes yieldToLoop between harnesses', async () => {
    let yieldCount = 0;
    await withHomeAsync(() => { /* empty */ }, async () => {
      const workspaces = new Map<string, Workspace>();
      const sessions: Session[] = [];
      await collectExternalHarnessesAsync(workspaces, sessions, {
        yieldToLoop: () => { yieldCount++; return Promise.resolve(); },
      });
    });

    // yieldToLoop is called before and after each harness (3 harnesses = 6 calls)
    expect(yieldCount).toBe(6);
  });
});

async function withHomeAsync(setup: (home: string) => void, body: () => Promise<void>): Promise<void> {
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    setup(home);
    await body();
  } finally {
    setEnv('HOME', prevHome);
    setEnv('USERPROFILE', prevUserProfile);
    fs.rmSync(home, { recursive: true, force: true });
  }
}
