import { useEffect, useRef, useState } from "react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useToast } from "@/context/ToastContext";

// A slim banner while offline (plus a toast when the connection comes back), and another while the
// server is slow to answer, which on the free hosting plan usually means it is waking up.
export default function OfflineBanner() {
  const online = useOnlineStatus();
  const toast = useToast();
  const wasOffline = useRef(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!online) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      toast.success("You're back online");
    }
  }, [online, toast]);

  useEffect(() => {
    const onSlow = (e) => setSlow(Boolean(e.detail));
    window.addEventListener("quiz-server-slow", onSlow);
    return () => window.removeEventListener("quiz-server-slow", onSlow);
  }, []);

  if (online && !slow) return null;
  return (
    <div className="offline-banner" role="status">
      {online ? "The server is waking up. The first load can take up to 30 seconds." : "You're offline. Some things may not load until you reconnect."}
    </div>
  );
}
