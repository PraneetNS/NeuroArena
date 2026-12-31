import React from 'react';
import { KEYMAP } from '@na/game-core';

export interface KeyHintProps extends React.HTMLAttributes<HTMLElement> {
  children?: React.ReactNode;
  binding?: keyof typeof KEYMAP;
  gamepad?: boolean;
}

export const KeyHint: React.FC<KeyHintProps> = ({ children, binding, gamepad = false, className = '', ...props }) => {
  const mapped = binding === undefined ? undefined : KEYMAP[binding];
  return (
    <kbd className={`na-keyhint ${className}`} {...props}>
      {mapped ? (gamepad ? mapped.gamepadGlyph : mapped.keyLabel) : children}
    </kbd>
  );
};
