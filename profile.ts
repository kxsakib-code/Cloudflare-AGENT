import type { PersonalProfile } from "./types";

function stringList(value: unknown, field: string, maxItems: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 200)) {
    throw new Error(`${field} must be a list of at most ${maxItems} non-empty strings (200 characters each)`);
  }
  return value.map((item) => item.trim());
}

export function validateProfile(input: unknown): PersonalProfile {
  if (!input || typeof input !== "object") throw new Error("profile must be an object");
  const value = input as Record<string, unknown>;
  for (const field of ["name", "location"]) {
    if (typeof value[field] !== "string" || !value[field].trim() || value[field].length > 200) throw new Error(`${field} is required and must be at most 200 characters`);
  }
  for (const field of ["minimumMonthlySalaryBDT", "maximumMonthlySalaryBDT", "minimumProjectValueBDT"]) {
    if (typeof value[field] !== "number" || !Number.isFinite(value[field]) || value[field] < 0 || value[field] > 1000000000) throw new Error(`${field} must be a valid non-negative BDT amount`);
  }
  if ((value.minimumMonthlySalaryBDT as number) > (value.maximumMonthlySalaryBDT as number)) throw new Error("minimum monthly salary cannot exceed maximum monthly salary");
  if (!Array.isArray(value.portfolioProjects) || value.portfolioProjects.length > 50) throw new Error("portfolioProjects must contain at most 50 projects");
  const portfolioProjects = value.portfolioProjects.map((project) => {
    if (!project || typeof project !== "object") throw new Error("portfolio project must be an object");
    const item = project as Record<string, unknown>;
    if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 200 || typeof item.summary !== "string" || item.summary.length > 2000) throw new Error("portfolio project name/summary is invalid");
    if (item.url !== undefined && typeof item.url !== "string") throw new Error("portfolio project URL is invalid");
    return { name: item.name.trim(), summary: item.summary.trim(), ...(typeof item.url === "string" ? { url: item.url.slice(0, 1000) } : {}) };
  });
  return {
    name: (value.name as string).trim(), location: (value.location as string).trim(),
    languages: stringList(value.languages, "languages", 30),
    primaryTracks: stringList(value.primaryTracks, "primaryTracks", 50),
    skills: stringList(value.skills, "skills", 200),
    minimumMonthlySalaryBDT: value.minimumMonthlySalaryBDT as number,
    maximumMonthlySalaryBDT: value.maximumMonthlySalaryBDT as number,
    minimumProjectValueBDT: value.minimumProjectValueBDT as number,
    preferredChannels: stringList(value.preferredChannels, "preferredChannels", 20),
    targetMarkets: stringList(value.targetMarkets, "targetMarkets", 50),
    portfolioProjects
  };
}
