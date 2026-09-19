import type { Taxonomy } from "@awareness/domain";
import { useQuery } from "@tanstack/react-query";
import { get } from "../api/client";

export function useTaxonomy() {
  const query = useQuery({ queryKey: ["taxonomy"], queryFn: () => get<Taxonomy>("/meta/taxonomy"), staleTime: Infinity });
  const data = query.data;
  return {
    data,
    skillName: (id: string) => data?.skills.find((s) => s.id === id)?.name ?? id,
    cueName: (id: string) => data?.cues.find((c) => c.id === id)?.name ?? id,
    domainName: (id: string) => data?.domains.find((d) => d.id === id)?.name ?? id,
  };
}
