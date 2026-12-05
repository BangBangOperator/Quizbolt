import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Shared dialog shell: blurred backdrop + centered card.
// - Esc, a click on the backdrop (or whatever calls onClose) closes it
// - page scroll is locked while it is open
// - Tab / Shift+Tab stay inside the dialog
// - focus starts on the element marked data-autofocus (or the dialog itself) and goes back to
//   whatever opened the dialog once it closes
export default function Modal({ onClose, titleId, role = "dialog", className = "", children }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (dialog.querySelector("[data-autofocus]") ?? dialog).focus({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === "Escape") {
        closeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...dialog.querySelectorAll(FOCUSABLE)];
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!dialog.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Rendered at the app root rather than inside the page: the page's entrance animation makes its own
  // stacking layer, which would trap the backdrop underneath the top bar and bottom nav.
  // (.app, not <body>, because the theme colors are defined on .app)
  const host = document.querySelector(".app") ?? document.body;

  return createPortal(
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className={`quiz-modal ${className}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    host,
  );
}
