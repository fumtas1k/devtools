import { describe, it, expect } from 'vitest';
import { tools, relatedToolGroups, getRelatedTools, MAX_RELATED_TOOLS } from '@/data/tools';

/** 関連ツールのまとまりの誤り（存在しない slug・1 件だけのまとまり・まとまり内の重複）を返す */
function findGroupErrors(groups: readonly (readonly string[])[], slugs: string[]): string[] {
  const errors: string[] = [];
  groups.forEach((group, i) => {
    if (group.length < 2) errors.push(`group ${i}: 2 件未満`);
    if (new Set(group).size !== group.length) errors.push(`group ${i}: 重複`);
    for (const slug of group) {
      if (!slugs.includes(slug)) errors.push(`group ${i}: 未知の slug ${slug}`);
    }
  });
  return errors;
}

describe('関連ツール（#1089）', () => {
  const slugs = tools.map((t) => t.slug);

  it('まとまりは実在する slug だけで、2 件以上・重複なし', () => {
    expect(findGroupErrors(relatedToolGroups, slugs)).toEqual([]);
  });

  it('陽性対照: 未知の slug・1 件だけ・重複を検出する', () => {
    expect(
      findGroupErrors([['base64', 'no-such-tool'], ['base64'], ['url-encode', 'url-encode']], slugs)
    ).toEqual(['group 0: 未知の slug no-such-tool', 'group 1: 2 件未満', 'group 2: 重複']);
  });

  it('自分自身を含まず、重複せず、上限件数以内', () => {
    for (const slug of slugs) {
      const related = getRelatedTools(slug).map((t) => t.slug);
      expect(related).not.toContain(slug);
      expect(new Set(related).size).toBe(related.length);
      expect(related.length).toBeLessThanOrEqual(MAX_RELATED_TOOLS);
    }
  });

  it('同じまとまりのツールを、まとまりの順・書いた順に返す', () => {
    // cert-decoder は「証明書・鍵」と「SAML」の 2 つのまとまりに入る
    expect(getRelatedTools('cert-decoder').map((t) => t.slug)).toEqual([
      'key-converter',
      'csr-generator',
      'saml-decoder',
    ]);
    expect(getRelatedTools('jwt-decoder').map((t) => t.slug)).toEqual([
      'jwt-generator',
      'saml-decoder',
    ]);
  });

  it('関連ツールが 1 件もないツールは空（ページには出さない）', () => {
    expect(getRelatedTools('contrast-matrix')).toEqual([]);
  });
});
