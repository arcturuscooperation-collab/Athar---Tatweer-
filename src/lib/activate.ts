import type React from 'react';

/**
 * Makes a clickable card keyboard-operable. Cards that hold other buttons (save, call, WhatsApp)
 * can't be a <button> themselves, so they get the button role, a tab stop and Enter/Space handling.
 * Keys pressed on a nested control are left to that control.
 */
export function activateProps(onActivate: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
