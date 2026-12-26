import { describe, expect, it } from 'vitest';
import { detectConfigFormat } from '../detect';

describe('detectConfigFormat', () => {
  it.each([
    ['config.json', 'json'],
    ['CONFIG.JSON', 'json'],
    ['docker-compose.yml', 'yaml'],
    ['values.yaml', 'yaml'],
    ['pyproject.toml', 'toml'],
    ['.env', 'dotenv'],
    ['.env.local', 'dotenv'],
    ['app.env', 'dotenv'],
  ] as const)('%s → %s', (name, expected) => {
    expect(detectConfigFormat(name)).toBe(expected);
  });

  it.each(['notes.txt', 'Makefile', 'environment.ts', 'my.env.example', 'json'])(
    '%s は判別しない',
    (name) => {
      expect(detectConfigFormat(name)).toBeNull();
    }
  );
});
