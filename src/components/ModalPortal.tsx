import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

let activeModalLocks = 0;
let savedBodyOverflow = '';
let savedHtmlOverflow = '';
let savedBodyOverscroll = '';

function lockViewportScroll() {
  if (typeof document === 'undefined') return;
  if (activeModalLocks === 0) {
    savedBodyOverflow = document.body.style.overflow;
    savedHtmlOverflow = document.documentElement.style.overflow;
    savedBodyOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
  }
  activeModalLocks += 1;
}

function unlockViewportScroll() {
  if (typeof document === 'undefined') return;
  activeModalLocks = Math.max(0, activeModalLocks - 1);
  if (activeModalLocks === 0) {
    document.body.style.overflow = savedBodyOverflow;
    document.documentElement.style.overflow = savedHtmlOverflow;
    document.body.style.overscrollBehavior = savedBodyOverscroll;
  }
}

interface ModalPortalProps {
  children: React.ReactNode;
  lockScroll?: boolean;
}

/**
 * Renders modals, bottom sheets, drawers, and lightboxes directly into document.body
 * so position:fixed overlays are never trapped inside animated/transformed ancestors,
 * while locking background page scroll to prevent overscroll displacement.
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({ children, lockScroll = true }) => {
  useEffect(() => {
    if (!lockScroll) return;
    lockViewportScroll();
    return () => unlockViewportScroll();
  }, [lockScroll]);

  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
};
