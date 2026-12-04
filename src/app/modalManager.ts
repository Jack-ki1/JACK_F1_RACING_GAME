export type ActiveModalId = 'none' | 'settings' | 'controls';

export function resolveEscapeModalClose(
  activeModal: ActiveModalId,
  isListeningForKey: boolean
): ActiveModalId {
  if (isListeningForKey) return activeModal;
  return 'none';
}
