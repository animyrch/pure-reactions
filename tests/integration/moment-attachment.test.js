import { describe, expect, it } from 'vitest';
import {
  momentAttachmentMomentId,
  momentGuardCollectionName,
} from '#lib/helpers/momentAttachment.js';
import { momentDeleteConfirmText } from '#lib/helpers/moments.js';

describe('moment attachment guard', () => {
  it('names the guard collection from the moments collection', () => {
    expect(momentGuardCollectionName('moments')).toBe('momentGuards');
    expect(momentGuardCollectionName('moments-local')).toBe('momentGuards-local');
    expect(momentGuardCollectionName('moments_local')).toBe('momentGuards_local');
    expect(momentGuardCollectionName('reactions')).toBe('');
  });

  it('contends when a moment reaction is published, attached, or moved', () => {
    const draft = { isMomentReaction: true, momentId: 'moment-1', isPublished: false };
    expect(momentAttachmentMomentId(draft, { isPublished: true })).toBe('moment-1');
    expect(momentAttachmentMomentId(draft, { reactionConfigs: {} })).toBe('');
    expect(momentAttachmentMomentId(
      { isMomentReaction: false, isPublished: false },
      { isMomentReaction: true, momentId: 'moment-2' },
    )).toBe('moment-2');
    expect(momentAttachmentMomentId(draft, { momentId: 'moment-3' })).toBe('moment-3');
    expect(momentAttachmentMomentId(draft, { momentId: 'moment/3' })).toBe('');
    expect(momentAttachmentMomentId({ isPublished: false }, { isPublished: true })).toBe('');
  });

  it('tells the owner that unpublished reactions are deleted with the moment', () => {
    expect(momentDeleteConfirmText('Quiet take')).toBe(
      'Quiet take will be removed, along with your unpublished reactions on it. This cannot be undone.',
    );
    expect(momentDeleteConfirmText('  ')).toMatch(/^This moment will be removed/);
  });
});
