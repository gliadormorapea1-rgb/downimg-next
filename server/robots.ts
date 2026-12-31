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

    const ua = userAgent.toLowerCase().trim();
    const productToken = ua.split(/[\s/]/)[0];
    const matched =
      groups.get(ua) ||
      (productToken ? groups.get(productToken) : undefined) ||
      [...groups.entries()].find(
        ([agent]) => agent !== '*' && agent.length >= 3 && ua.includes(agent)
      )?.[1] ||
      groups.get('*');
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
      const rawPattern = rule.path.trim();
      if (!rawPattern) continue;
      const anchoredEnd = rawPattern.endsWith('$');
      const patternBody = anchoredEnd ? rawPattern.slice(0, -1) : rawPattern;
      const escaped = patternBody
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      const regexStr = anchoredEnd ? `^${escaped}$` : `^${escaped}`;
      try {
        const re = new RegExp(regexStr);
        if (re.test(target)) {
          const len = patternBody.length;
          if (!bestMatch || len > bestMatch.length || (len === bestMatch.length && rule.allow)) {
            bestMatch = { length: len, allow: rule.allow };
          }
        }
      } catch {
        if (target.startsWith(patternBody)) {
          const len = patternBody.length;
          if (!bestMatch || len > bestMatch.length || (len === bestMatch.length && rule.allow)) {
            bestMatch = { length: len, allow: rule.allow };
          }
        }
      }
    }
    return bestMatch ? bestMatch.allow : true;
  }
}
