import type { AgentMode, MemoryItem, MemoryScope } from "./types";

export function scopeForCategory(category: MemoryItem["category"]): MemoryScope {
  if (category === "client_leads") return "clients";
  if (category === "service_packages") return "services";
  if (category === "job_applications") return "applications";
  if (["projects", "portfolio", "project_history"].includes(category)) return "projects";
  if (["identity", "professional_profile", "technical_skills", "certificates", "education", "work_history"].includes(category)) return "profile";
  return "career";
}

const scopesByMode: Record<AgentMode, MemoryScope[]> = {
  career: ["career", "applications", "profile", "projects"],
  outsourcing: ["clients", "services", "profile", "projects"],
  portfolio: ["projects", "services", "profile"]
};

export function selectApprovedMemory(items: MemoryItem[], mode: AgentMode, query: string, maxItems = 20, maxChars = 12000): MemoryItem[] {
  const allowed = new Set(scopesByMode[mode]);
  const words = new Set(query.toLowerCase().split(/[^a-z0-9+#.-]+/).filter((word) => word.length > 3));
  const candidates = items.filter((item) => item.approved && allowed.has(item.scope || scopeForCategory(item.category)));
  const scored = candidates.map((item) => {
    const content = item.content.toLowerCase();
    const score = [...words].reduce((total, word) => total + (content.includes(word) ? 1 : 0), 0);
    return { item, score };
  });
  if (scored.some((entry) => entry.score > 0)) scored.sort((left, right) => right.score - left.score || right.item.updatedAt.localeCompare(left.item.updatedAt));
  let used = 0;
  const selected: MemoryItem[] = [];
  for (const { item } of scored) {
    const content = item.content.slice(0, Math.max(0, maxChars - used));
    if (!content) break;
    selected.push({ ...item, content });
    used += content.length;
    if (selected.length >= maxItems || used >= maxChars) break;
  }
  return selected;
}
