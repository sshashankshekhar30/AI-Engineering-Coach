/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { afterEach, describe, it, expect } from 'vitest';
import { findXcodeDirs, parseXcodeDatabases, parseXcodeDatabasesAsync } from './parser-xcode';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-engineer-coach-xcode-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function hasSqlite3(): boolean {
  try {
    execFileSync('sqlite3', ['--version'], { encoding: 'utf-8', timeout: 3000, cwd: os.tmpdir() });
    return true;
  } catch {
    return false;
  }
}

function createTestDb(dbPath: string): void {
  const lines = [
    'CREATE TABLE Conversation (id TEXT, title TEXT, createdAt REAL, updatedAt REAL);',
    'CREATE TABLE Turn (rowID INTEGER PRIMARY KEY, id TEXT, conversationID TEXT, role TEXT, data TEXT, createdAt REAL);',
    "INSERT INTO Conversation VALUES ('conv-1', 'Test Conversation', 1700000000, 1700001000);",
    "INSERT INTO Turn VALUES (1, 'turn-1', 'conv-1', 'user', '{\"content\":\"Hello, fix this bug\"}', 1700000100);",
    "INSERT INTO Turn VALUES (2, 'turn-2', 'conv-1', 'assistant', '{\"content\":\"I will fix the bug\"}', 1700000200);",
  ];
  execFileSync('sqlite3', [dbPath, lines.join('\n')], { encoding: 'utf-8', timeout: 5000, cwd: os.tmpdir() });
}

function createMultiTurnDb(dbPath: string): void {
  const lines = [
    'CREATE TABLE Conversation (id TEXT, title TEXT, createdAt REAL, updatedAt REAL);',
    'CREATE TABLE Turn (rowID INTEGER PRIMARY KEY, id TEXT, conversationID TEXT, role TEXT, data TEXT, createdAt REAL);',
    "INSERT INTO Conversation VALUES ('conv-multi', 'Multi Turn', 1700000000, 1700003000);",
    'INSERT INTO Turn VALUES (1, \'t1\', \'conv-multi\', \'user\', \'{"content":"Describe the architecture","requestType":"conversation"}\', 1700000100);',
    'INSERT INTO Turn VALUES (2, \'t2\', \'conv-multi\', \'assistant\', \'{"content":"The architecture uses MVC pattern"}\', 1700000200);',
    'INSERT INTO Turn VALUES (3, \'t3\', \'conv-multi\', \'user\', \'{"content":"Now refactor the controller","requestType":"editAgent","references":[{"uri":"file:///src/controller.swift"}]}\', 1700000300);',
    'INSERT INTO Turn VALUES (4, \'t4\', \'conv-multi\', \'assistant\', \'{"content":"Done","fileEdits":[{"filePath":"/src/controller.swift"}],"editAgentRounds":[{"reply":"Refactored","toolCalls":[{"name":"edit_file"}]}]}\', 1700000400);',
  ];
  execFileSync('sqlite3', [dbPath, lines.join('\n')], { encoding: 'utf-8', timeout: 5000, cwd: os.tmpdir() });
}

function createCanceledTurnDb(dbPath: string): void {
  const lines = [
    'CREATE TABLE Conversation (id TEXT, title TEXT, createdAt REAL, updatedAt REAL);',
    'CREATE TABLE Turn (rowID INTEGER PRIMARY KEY, id TEXT, conversationID TEXT, role TEXT, data TEXT, createdAt REAL);',
    "INSERT INTO Conversation VALUES ('conv-cancel', 'Canceled', 1700000000, 1700001000);",
    'INSERT INTO Turn VALUES (1, \'tc1\', \'conv-cancel\', \'user\', \'{"content":"Generate a long file"}\', 1700000100);',
    'INSERT INTO Turn VALUES (2, \'tc2\', \'conv-cancel\', \'assistant\', \'{"content":"Starting...","turnStatus":"canceled"}\', 1700000200);',
  ];
  execFileSync('sqlite3', [dbPath, lines.join('\n')], { encoding: 'utf-8', timeout: 5000, cwd: os.tmpdir() });
}

describe('findXcodeDirs', () => {
  it('returns empty array when xcode dir does not exist', () => {
    const prevHome = process.env.HOME;
    const home = makeTempDir();
    process.env.HOME = home;
    try {
      const dirs = findXcodeDirs();
      expect(dirs).toEqual([]);
    } finally {
      process.env.HOME = prevHome;
    }
  });

  it('returns xcode base dir when it exists', () => {
    const prevHome = process.env.HOME;
    const home = makeTempDir();
    const xcodeDir = path.join(home, '.config', 'github-copilot', 'xcode');
    fs.mkdirSync(xcodeDir, { recursive: true });
    process.env.HOME = home;
    try {
      const dirs = findXcodeDirs();
      expect(dirs).toHaveLength(1);
      expect(dirs[0]).toBe(xcodeDir);
    } finally {
      process.env.HOME = prevHome;
    }
  });
});

describe('parseXcodeDatabases', () => {
  it('returns empty array for non-existent directory', () => {
    const sessions = parseXcodeDatabases('/nonexistent/path');
    expect(sessions).toEqual([]);
  });

  it('returns empty array when no db files present', () => {
    const xcodeBase = makeTempDir();
    const machineDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(machineDir, { recursive: true });
    const sessions = parseXcodeDatabases(xcodeBase);
    expect(sessions).toEqual([]);
  });

  it('returns empty for a directory with non-db files', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    fs.writeFileSync(path.join(convDir, 'readme.txt'), 'not a db');
    const sessions = parseXcodeDatabases(xcodeBase);
    expect(sessions).toEqual([]);
  });

  it.skipIf(!hasSqlite3())('parses a valid SQLite database into sessions', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    const dbPath = path.join(convDir, 'test.db');
    createTestDb(dbPath);

    const sessions = parseXcodeDatabases(xcodeBase);

    expect(sessions).toHaveLength(1);
    expect(sessions[0].sessionId).toBe('conv-1');
    expect(sessions[0].workspaceName).toBe('Test Conversation');
    expect(sessions[0].harness).toBe('Xcode');
    expect(sessions[0].requests).toHaveLength(1);
    expect(sessions[0].requests[0].messageText).toContain('Hello, fix this bug');
    expect(sessions[0].requests[0].agentName).toBe('Copilot (Xcode)');
  });

  it.skipIf(!hasSqlite3())('parses multi-turn conversations', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    const dbPath = path.join(convDir, 'multi.db');
    createMultiTurnDb(dbPath);

    const sessions = parseXcodeDatabases(xcodeBase);

    expect(sessions).toHaveLength(1);
    expect(sessions[0].requests).toHaveLength(2);
    expect(sessions[0].requests[0].agentMode).toBe('conversation');
    expect(sessions[0].requests[1].agentMode).toBe('editAgent');
    expect(sessions[0].requests[1].editedFiles).toContain('/src/controller.swift');
    expect(sessions[0].requests[1].toolsUsed).toContain('edit_file');
    expect(sessions[0].requests[1].referencedFiles).toContain('file:///src/controller.swift');
  });

  it.skipIf(!hasSqlite3())('handles canceled turns', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    const dbPath = path.join(convDir, 'cancel.db');
    createCanceledTurnDb(dbPath);

    const sessions = parseXcodeDatabases(xcodeBase);

    expect(sessions).toHaveLength(1);
    expect(sessions[0].requests[0].isCanceled).toBe(true);
  });

  it.skipIf(!hasSqlite3())('handles multiple db files across machine IDs', () => {
    const xcodeBase = makeTempDir();
    const convDir1 = path.join(xcodeBase, 'machine-a', 'conversations');
    const convDir2 = path.join(xcodeBase, 'machine-b', 'conversations');
    fs.mkdirSync(convDir1, { recursive: true });
    fs.mkdirSync(convDir2, { recursive: true });
    createTestDb(path.join(convDir1, 'db1.db'));
    createTestDb(path.join(convDir2, 'db2.db'));

    const sessions = parseXcodeDatabases(xcodeBase);

    expect(sessions).toHaveLength(2);
  });

  it.skipIf(!hasSqlite3())('handles empty conversations gracefully', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    const dbPath = path.join(convDir, 'empty.db');
    const sql = `
      CREATE TABLE Conversation (id TEXT, title TEXT, createdAt REAL, updatedAt REAL);
      CREATE TABLE Turn (rowID INTEGER PRIMARY KEY, id TEXT, conversationID TEXT, role TEXT, data TEXT, createdAt REAL);
      INSERT INTO Conversation VALUES ('conv-empty', 'Empty Chat', 1700000000, 1700001000);
    `;
    execFileSync('sqlite3', [dbPath, sql], { encoding: 'utf-8', timeout: 5000, cwd: os.tmpdir() });

    const sessions = parseXcodeDatabases(xcodeBase);
    expect(sessions).toHaveLength(0);
  });

  it.skipIf(!hasSqlite3())('sets default workspace name when title is null', () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    const dbPath = path.join(convDir, 'notitle.db');
    const sql = `
      CREATE TABLE Conversation (id TEXT, title TEXT, createdAt REAL, updatedAt REAL);
      CREATE TABLE Turn (rowID INTEGER PRIMARY KEY, id TEXT, conversationID TEXT, role TEXT, data TEXT, createdAt REAL);
      INSERT INTO Conversation VALUES ('conv-notitle', NULL, 1700000000, 1700001000);
      INSERT INTO Turn VALUES (1, 't1', 'conv-notitle', 'user', '{"content":"Hello"}', 1700000100);
      INSERT INTO Turn VALUES (2, 't2', 'conv-notitle', 'assistant', '{"content":"Hi"}', 1700000200);
    `;
    execFileSync('sqlite3', [dbPath, sql], { encoding: 'utf-8', timeout: 5000, cwd: os.tmpdir() });

    const sessions = parseXcodeDatabases(xcodeBase);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].workspaceName).toBe('Xcode Chat');
  });
});

describe('parseXcodeDatabasesAsync', () => {
  it('returns empty array for non-existent directory', async () => {
    const sessions = await parseXcodeDatabasesAsync('/nonexistent/path');
    expect(sessions).toEqual([]);
  });

  it.skipIf(!hasSqlite3())('parses the same db as the sync version', async () => {
    const xcodeBase = makeTempDir();
    const convDir = path.join(xcodeBase, 'machine-1', 'conversations');
    fs.mkdirSync(convDir, { recursive: true });
    createTestDb(path.join(convDir, 'test.db'));

    const syncSessions = parseXcodeDatabases(xcodeBase);
    const asyncSessions = await parseXcodeDatabasesAsync(xcodeBase);

    expect(asyncSessions).toHaveLength(syncSessions.length);
    expect(asyncSessions[0].sessionId).toBe(syncSessions[0].sessionId);
    expect(asyncSessions[0].requests).toHaveLength(syncSessions[0].requests.length);
  });
});
