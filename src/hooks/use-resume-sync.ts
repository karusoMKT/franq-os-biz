import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** When the app returns to the foreground, silently revalidate the session and refresh data. */
export function useResumeSync(onResume?: () => void) {
  const qc = useQueryClient();
  const cb = useRef(onResume);
  cb.current = onResume;
  useEffect(() => {
    const handler = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { data } = await supabase.auth.getSession();
        const exp = data.session?.expires_at ?? 0;
        if (data.session && exp * 1000 - Date.now() < 60_000) {
          await supabase.auth.refreshSession();
        }
      } catch (e) {
        console.warn("[resume] falha ao revalidar sessão", e);
      }
      qc.invalidateQueries();
      cb.current?.();
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }, [qc]);
}
