import { useEffect, useRef } from "react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useToast } from "@/context/ToastContext";

// A slim banner while offline, plus a toast when the connection comes back.
export default function OfflineBanner() {
  const online = useOnlineStatus();
  const toast = useToast();
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      toast.success("You're back online");
    }
  }, [online, toast]);

  if (online) return null;
  return (
    <div className="offline-banner" role="status">
      You're offline. Some things may not load until you reconnect.
    </div>
  );
}
