/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, expect } from 'vitest';
import { ImageAnalyzer } from './analyzer-images';
import { Session, SessionRequest } from './types/session-types';

function makeRequest(overrides: Partial<SessionRequest> = {}): SessionRequest {
  return {
    requestId: 'req-' + Math.random().toString(36).slice(2, 8),
    timestamp: Date.now(),
    messageText: 'describe the screenshot in detail',
    responseText: 'I can see a dashboard with metrics',
    isCanceled: false,
    agentName: 'Copilot',
    agentMode: 'chat',
    modelId: 'gpt-4.1',
    toolsUsed: [],
    editedFiles: [],
    referencedFiles: [],
    slashCommand: '',
    variableKinds: {},
    customInstructions: [],
    skillsUsed: [],
    firstProgress: 100,
    totalElapsed: 2000,
    messageLength: 35,
    responseLength: 34,
    userCode: [],
    aiCode: [{ language: 'typescript', loc: 10 }],
    toolConfirmations: [],
    promptTokens: null,
    completionTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    compaction: null,
    todoSnapshot: null,
    workType: 'other',
    ...overrides,
  };
}

function makeSession(overrides: Partial<Session> = {}): Session {
  const now = Date.now();
  const base: Session = {
    sessionId: 'sess-' + Math.random().toString(36).slice(2, 8),
    workspaceId: 'ws-1',
    workspaceName: 'my-project',
    location: 'panel',
    harness: 'Local Agent',
    creationDate: now - 3600000,
    lastMessageDate: now,
    requestCount: 1,
    requests: [makeRequest()],
    ...overrides,
  };
  base.requestCount = base.requests.length;
  return base;
}

function createAnalyzer(sessions: Session[]): ImageAnalyzer {
  return new ImageAnalyzer(sessions, new Map());
}

describe('ImageAnalyzer', () => {
  describe('getImageGallery', () => {
    it('returns empty gallery when no sessions have images', () => {
      const sessions = [makeSession()];
      const analyzer = createAnalyzer(sessions);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments).toHaveLength(0);
      expect(gallery.stories).toHaveLength(0);
      expect(gallery.journeys).toHaveLength(0);
      expect(gallery.qualityFlags).toHaveLength(0);
      expect(gallery.summary.totalImages).toBe(0);
      expect(gallery.summary.totalMoments).toBe(0);
      expect(gallery.summary.totalSessions).toBe(0);
      expect(gallery.summary.avgImagesPerMoment).toBe(0);
    });

    it('extracts image moments from requests with image variable kinds', () => {
      const ts = Date.now();
      const req = makeRequest({
        requestId: 'r1',
        timestamp: ts,
        variableKinds: { image: 2 },
        modelId: 'gpt-4o',
        agentMode: 'chat',
        editedFiles: ['src/app.ts'],
        aiCode: [{ language: 'typescript', loc: 15 }],
      });
      const session = makeSession({
        sessionId: 'sess-1',
        workspaceId: 'ws-1',
        workspaceName: 'my-project',
        requests: [req],
      });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments).toHaveLength(1);
      expect(gallery.moments[0].imageCount).toBe(2);
      expect(gallery.moments[0].model).toBe('gpt-4o');
      expect(gallery.moments[0].workspace).toBe('my-project');
      expect(gallery.moments[0].sessionId).toBe('sess-1');
      expect(gallery.moments[0].aiLoc).toBe(15);
      expect(gallery.moments[0].editedFiles).toEqual(['src/app.ts']);
      expect(gallery.moments[0].turnNumber).toBe(1);
      expect(gallery.moments[0].sessionTurns).toBe(1);
      expect(gallery.summary.totalImages).toBe(2);
      expect(gallery.summary.totalMoments).toBe(1);
      expect(gallery.summary.totalSessions).toBe(1);
    });

    it('sorts moments newest first', () => {
      const ts = Date.now();
      const req1 = makeRequest({ requestId: 'r1', timestamp: ts - 1000, variableKinds: { image: 1 } });
      const req2 = makeRequest({ requestId: 'r2', timestamp: ts, variableKinds: { image: 1 } });
      const session = makeSession({ requests: [req1, req2] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments).toHaveLength(2);
      expect(gallery.moments[0].timestamp).toBe(ts);
      expect(gallery.moments[1].timestamp).toBe(ts - 1000);
    });

    it('skips requests with zero or no images', () => {
      const req1 = makeRequest({ variableKinds: { image: 0 } });
      const req2 = makeRequest({ variableKinds: {} });
      const req3 = makeRequest({ variableKinds: { image: 1 } });
      const session = makeSession({ requests: [req1, req2, req3] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments).toHaveLength(1);
    });

    it('computes summary stats correctly', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 3 }, modelId: 'gpt-4o' }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 2 }, modelId: 'claude' }),
      ];
      const session = makeSession({ workspaceName: 'project-a', requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.summary.totalImages).toBe(5);
      expect(gallery.summary.totalMoments).toBe(2);
      expect(gallery.summary.avgImagesPerMoment).toBe(2.5);
      expect(gallery.summary.topWorkspace).toBe('project-a');
      expect(gallery.summary.topModel).toBe('gpt-4o');
    });

    it('computes daily image counts', () => {
      const ts1 = new Date('2025-03-01T10:00:00Z').getTime();
      const ts2 = new Date('2025-03-01T14:00:00Z').getTime();
      const ts3 = new Date('2025-03-02T10:00:00Z').getTime();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts1, variableKinds: { image: 1 } }),
        makeRequest({ requestId: 'r2', timestamp: ts2, variableKinds: { image: 2 } }),
        makeRequest({ requestId: 'r3', timestamp: ts3, variableKinds: { image: 1 } }),
      ];
      const session = makeSession({ requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.summary.dailyImages.length).toBeGreaterThanOrEqual(1);
      const totalDaily = gallery.summary.dailyImages.reduce((s, d) => s + d.count, 0);
      expect(totalDaily).toBe(4);
    });

    it('truncates prompt and response excerpts', () => {
      const longPrompt = 'a'.repeat(200);
      const longResponse = 'b'.repeat(300);
      const req = makeRequest({
        messageText: longPrompt,
        responseText: longResponse,
        variableKinds: { image: 1 },
      });
      const session = makeSession({ requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments[0].promptExcerpt.length).toBeLessThanOrEqual(120);
      expect(gallery.moments[0].responseExcerpt.length).toBeLessThanOrEqual(200);
    });

    it('handles agent name fallback', () => {
      const req = makeRequest({
        variableKinds: { image: 1 },
        agentMode: '',
        agentName: 'my-agent',
      });
      const session = makeSession({ requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.moments[0].agent).toBe('my-agent');
    });

    it('applies date filter', () => {
      const ts1 = new Date('2025-01-15T10:00:00Z').getTime();
      const ts2 = new Date('2025-03-15T10:00:00Z').getTime();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts1, variableKinds: { image: 1 } }),
        makeRequest({ requestId: 'r2', timestamp: ts2, variableKinds: { image: 1 } }),
      ];
      const session = makeSession({ requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery({ fromDate: '2025-02-01', toDate: '2025-04-01' });

      expect(gallery.moments).toHaveLength(1);
      expect(gallery.moments[0].id).toBe('r2');
    });
  });

  describe('buildJourneys', () => {
    it('groups moments by workspace into journeys', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 1 }, modelId: 'gpt-4o' }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 1 }, modelId: 'claude' }),
      ];
      const session = makeSession({ workspaceId: 'ws-1', workspaceName: 'project', requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.journeys).toHaveLength(1);
      expect(gallery.journeys[0].moments).toHaveLength(2);
      expect(gallery.journeys[0].distinctModels).toBe(2);
      expect(gallery.journeys[0].workspace).toBe('project');
    });

    it('skips workspaces with fewer than 2 moments', () => {
      const req = makeRequest({ variableKinds: { image: 1 } });
      const session = makeSession({ workspaceId: 'ws-single', requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.journeys).toHaveLength(0);
    });

    it('computes totalAiLoc across journey moments', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 1 }, aiCode: [{ language: 'ts', loc: 10 }] }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 1 }, aiCode: [{ language: 'ts', loc: 20 }] }),
      ];
      const session = makeSession({ requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.journeys[0].totalAiLoc).toBe(30);
    });
  });

  describe('buildStories', () => {
    it('groups moments by session into stories', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 1 } }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 2 } }),
      ];
      const session = makeSession({ sessionId: 'sess-story', requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.stories).toHaveLength(1);
      expect(gallery.stories[0].sessionId).toBe('sess-story');
      expect(gallery.stories[0].totalImages).toBe(3);
      expect(gallery.stories[0].moments).toHaveLength(2);
    });

    it('skips sessions with fewer than 2 image moments', () => {
      const req = makeRequest({ variableKinds: { image: 1 } });
      const session = makeSession({ requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.stories).toHaveLength(0);
    });

    it('collects edited files across story moments', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 1 }, editedFiles: ['a.ts'] }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 1 }, editedFiles: ['b.ts', 'a.ts'] }),
      ];
      const session = makeSession({ requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.stories[0].editedFiles).toContain('a.ts');
      expect(gallery.stories[0].editedFiles).toContain('b.ts');
    });
  });

  describe('quality flags', () => {
    it('flags prompts with more than 3 images per turn', () => {
      const ts = Date.now();
      const reqs = [
        makeRequest({ requestId: 'r1', timestamp: ts, variableKinds: { image: 5 } }),
        makeRequest({ requestId: 'r2', timestamp: ts + 1000, variableKinds: { image: 1 } }),
      ];
      const session = makeSession({ requests: reqs });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      const tooMany = gallery.qualityFlags.find(f => f.kind === 'too-many-per-turn');
      expect(tooMany).toBeDefined();
      expect(tooMany!.severity).toBe('warn');
      expect(tooMany!.moments).toHaveLength(1);
    });

    it('flags image prompts with very short text', () => {
      const ts = Date.now();
      const req = makeRequest({
        requestId: 'r1',
        timestamp: ts,
        messageText: 'fix this',
        variableKinds: { image: 1 },
      });
      const session = makeSession({ requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      const noContext = gallery.qualityFlags.find(f => f.kind === 'image-without-context');
      expect(noContext).toBeDefined();
      expect(noContext!.severity).toBe('warn');
    });

    it('does not flag prompts with sufficient context and few images', () => {
      const ts = Date.now();
      const req = makeRequest({
        requestId: 'r1',
        timestamp: ts,
        messageText: 'Here is a screenshot of the login page. Please fix the alignment of the button.',
        variableKinds: { image: 2 },
      });
      const session = makeSession({ requests: [req] });
      const analyzer = createAnalyzer([session]);
      const gallery = analyzer.getImageGallery();

      expect(gallery.qualityFlags).toHaveLength(0);
    });
  });
});
