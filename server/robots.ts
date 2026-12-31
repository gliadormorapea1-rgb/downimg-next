interface RobotRule {
  allow: boolean;
  path: string;
}

interface AgentRules {
  rules: RobotRule[];
  crawlDelayMs?: number;
}

export class RobotsPolicy {
  private readonly rules: RobotRule[];
  public readonly crawlDelayMs?: number;

  constructor(rules: RobotRule[] = [], crawlDelayMs?: number) {
    this.rules = rules;
    this.crawlDelayMs = crawlDelayMs;
  }

  static parse(content: string, userAgent = 'UniversalImageCrawler'): RobotsPolicy {
    const groups = new Map<string, AgentRules>();
    let currentAgents: string[] = [];
    let sawRule = false;

    for (const rawLine of (content || '').split(/\r?\n/)) {
      const line = rawLine.split('#')[0].trim();
      if (!line) continue;
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const field = line.slice(0, colonIdx).trim().toLowerCase();
      const value = line.slice(colonIdx + 1).trim();

      if (field === 'user-agent') {
        if (sawRule) {
          currentAgents = [];
          sawRule = false;
        }
        const agentKey = value.toLowerCase();
        currentAgents.push(agentKey);
        if (!groups.has(agentKey)) {
          groups.set(agentKey, { rules: [] });
        }
      } else if (currentAgents.length > 0) {
        if (field === 'disallow' || field === 'allow') {
          sawRule = true;
          if (!value) continue;
          for (const agent of currentAgents) {
            groups.get(agent)!.rules.push({
              allow: field === 'allow',
              path: value,
            });
          }
        } else if (field === 'crawl-delay') {
          const sec = Number.parseFloat(value);
          if (Number.isFinite(sec) && sec >= 0) {
            const ms = Math.min(Math.round(sec * 1000), 10000);
            for (const agent of currentAgents) {
              groups.get(agent)!.crawlDelayMs = ms;
            }
          }
        }
      }
    }

    const ua = userAgent.toLowerCase();
    const matched = groups.get(ua) || groups.get('*');
    if (!matched) {
      return new RobotsPolicy();
    }
    return new RobotsPolicy(matched.rules, matched.crawlDelayMs);
  }

  isAllowed(url: string): boolean {
    if (this.rules.length === 0) return true;
    let target = '/';
    try {
      const parsed = new URL(url);
      target = parsed.pathname + parsed.search;
    } catch {
      return false;
    }

    let bestMatch: { length: number; allow: boolean } | null = null;
    for (const rule of this.rules) {
      const pattern = rule.path;
      const escaped = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      const anchoredEnd = pattern.endsWith('$');
      const regexStr = anchoredEnd ? `^${escaped.slice(0, -2)}$` : `^${escaped}`;
      try {
        const re = new RegExp(regexStr);
        if (re.test(target)) {
          const len = pattern.length;
          if (!bestMatch || len > bestMatch.length || (len === bestMatch.length && rule.allow)) {
            bestMatch = { length: len, allow: rule.allow };
          }
        }
      } catch {
        if (target.startsWith(pattern)) {
          const len = pattern.length;
          if (!bestMatch || len > bestMatch.length || (len === bestMatch.length && rule.allow)) {
            bestMatch = { length: len, allow: rule.allow };
          }
        }
      }
    }
    return bestMatch ? bestMatch.allow : true;
  }
}
