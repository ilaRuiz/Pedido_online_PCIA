import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { cacheKey } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";

/** Only watches published versions. Browsers never run or write catalog syncs. */
export function CatalogBackgroundSync() {
  const queryClient = useQueryClient();
  const filial = useAuthStore((state) => state.session?.filialCodigo ?? "dss");
  const { data } = useQuery({
    queryKey: ["catalog-published-versions", filial],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("api_cache")
        .select("rota,data")
        .in("rota", [
          `${cacheKey("/api/parceiros", filial)}:central:meta`,
          `${cacheKey("/api/estoque", filial)}:central:meta`,
        ]);
      if (error) throw error;
      return Object.fromEntries(
        (data ?? []).map((row) => [row.rota, (row.data as { snapshot?: string }).snapshot]),
      );
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const parceirosVersion = data?.[`${cacheKey("/api/parceiros", filial)}:central:meta`];
  const estoqueVersion = data?.[`${cacheKey("/api/estoque", filial)}:central:meta`];

  useEffect(() => {
    if (parceirosVersion)
      void queryClient.invalidateQueries({ queryKey: ["parceiros-cache-v1", filial] });
  }, [parceirosVersion, filial, queryClient]);
  useEffect(() => {
    if (estoqueVersion)
      void queryClient.invalidateQueries({ queryKey: ["estoque-cache-v2", filial] });
  }, [estoqueVersion, filial, queryClient]);
  return null;
}
