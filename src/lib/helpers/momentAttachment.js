const cleanId = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Guard docs share the moments collection suffix:
 * moments -> momentGuards, moments-local -> momentGuards-local.
 * A verified user can increment `revision` there. Moment deletion reads that
 * document in the same transaction, so a reaction created at the same time
 * contends with the delete instead of landing on a moment that is already gone.
 */
export function momentGuardCollectionName(momentsCollection) {
  if (typeof momentsCollection !== 'string' || !momentsCollection.startsWith('moments')) return '';
  return `momentGuards${momentsCollection.slice('moments'.length)}`;
}

export function momentAttachmentMomentId(previousData, dataToUpdate) {
  if (!dataToUpdate || typeof dataToUpdate !== 'object') return '';
  const has = (field) => Object.prototype.hasOwnProperty.call(dataToUpdate, field);
  const nextIsMoment = has('isMomentReaction')
    ? dataToUpdate.isMomentReaction === true
    : previousData?.isMomentReaction === true;
  if (!nextIsMoment) return '';
  const nextMomentId = has('momentId') ? cleanId(dataToUpdate.momentId) : cleanId(previousData?.momentId);
  if (!nextMomentId || nextMomentId.includes('/')) return '';

  const publishing = has('isPublished') && dataToUpdate.isPublished === true && previousData?.isPublished !== true;
  const attaching = has('isMomentReaction')
    && dataToUpdate.isMomentReaction === true
    && previousData?.isMomentReaction !== true;
  const moving = has('momentId') && cleanId(dataToUpdate.momentId) !== cleanId(previousData?.momentId);
  return publishing || attaching || moving ? nextMomentId : '';
}
