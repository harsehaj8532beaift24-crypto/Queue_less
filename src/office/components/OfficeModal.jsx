import React, { useEffect, useRef, useId } from 'react';
import { X } from 'lucide-react';

/**
 * Accessible native <dialog> modal wrapper following modern web guidelines.
 */
export function OfficeModal({ isOpen, onClose, title, children, maxWidth = '560px' }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      if (onClose) onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const handleBackdropClick = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const isOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (isOutside) {
      dialog.close();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="office-dialog"
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      style={{ width: `min(${maxWidth}, calc(100vw - 2rem))` }}
    >
      <div className="office-dialog-header">
        <h2 id={titleId} style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
          {title}
        </h2>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="btn-secondary"
          aria-label="Close dialog"
          style={{ width: '32px', height: '32px', minHeight: '32px', padding: 0, borderRadius: '6px' }}
        >
          <X size={16} />
        </button>
      </div>
      <div className="office-dialog-body">{children}</div>
    </dialog>
  );
}
