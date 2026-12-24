import type { ChatTurn, Env, MemoryItem, PersonaSummary, PersonalProfile } from "./types";
import { runAI } from "./providers";
import { stateStub } from "./state";

export function parsePersonaJson(
  text: string,
  current: PersonaSummary,
  totalTurns: number
): Omit<PersonaSummary, "version" | "updatedAt"> {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i)?.[1];
  const candidate = fenced || text.match(/\{[\s\S]*\}/)?.[0];
  if (!candidate) throw new Error("Persona synthesis did not return valid JSON");
  const parsed = JSON.parse(candidate) as Record<string, unknown>;
  const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
  if (!summary) throw new Error("Persona summary text was empty");
  const cleanList = (value: unknown, fallback: string[]) =>
    Array.isArray(value)
      ? value.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map((x) => x.trim().slice(0, 200)).slice(0, 12)
      : fallback;
  return {
    summary: summary.slice(0, 2500),
    communicationStyle: typeof parsed.communicationStyle === "string" && parsed.communicationStyle.trim()
      ? parsed.communicationStyle.trim().slice(0, 500)
      : current.communicationStyle,
    strengthsAndTraits: cleanList(parsed.strengthsAndTraits, current.strengthsAndTraits),
    prioritiesAndBoundaries: cleanList(parsed.prioritiesAndBoundaries, current.prioritiesAndBoundaries),
    turnCountAtLastUpdate: totalTurns
  };
}

export async function consolidatePersona(env: Env): Promise<{ updated: boolean; persona: PersonaSummary; provider?: string }> {
  const [persona, profile, memory, shortTermMeta] = await Promise.all([
    stateStub(env).fetch("https://state/persona").then((r) => r.json<PersonaSummary>()),
    stateStub(env).fetch("https://state/profile").then((r) => r.json<PersonalProfile>()),
    stateStub(env).fetch("https://state/memory").then((r) => r.json<MemoryItem[]>()),
    stateStub(env).fetch("https://state/memory/short-term?meta=1").then((r) => r.json<{ turns: ChatTurn[]; totalTurns: number }>())
  ]);

  const turns = shortTermMeta.turns || [];
  const approvedMemory = memory.filter((item) => item.approved).slice(-25);
  if (!turns.length && !approvedMemory.length) {
    return { updated: false, persona };
  }

  const aiResponse = await runAI(env, {
    mode: "career",
    taskType: "persona",
    requestId: crypto.randomUUID(),
    instruction: `Synthesize and improve an evolving understanding of the owner from their profile, approved memories, and recent cross-channel conversations so the agent and owner can work together seamlessly. Return JSON ONLY matching: {"summary":"concise 3-5 sentence synthesis of who the owner is, how they think, what motivates them, and how the agent should assist them","communicationStyle":"preferred tone, language habits, directness, formatting","strengthsAndTraits":["..."],"prioritiesAndBoundaries":["..."]}. Preserve accuracy; never invent credentials, jobs, or numbers.`,
    context: JSON.stringify({
      previousPersona: persona,
      profileSummary: {
        name: profile.name,
        location: profile.location,
        languages: profile.languages,
        primaryTracks: profile.primaryTracks,
        skills: profile.skills.slice(0, 20),
        targetMarkets: profile.targetMarkets
      },
      approvedMemory: approvedMemory.map((m) => ({ category: m.category, content: m.content.slice(0, 300) })),
      recentConversations: turns.slice(-24).map((t) => ({ role: t.role, channel: t.channel || "unknown", content: t.content.slice(0, 400) }))
    })
  });

  if (aiResponse.provider === "deterministic-fallback") {
    return { updated: false, persona, provider: aiResponse.provider };
  }

  const draft = parsePersonaJson(aiResponse.text, persona, shortTermMeta.totalTurns);
  const saveRes = await stateStub(env).fetch("https://state/persona", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft)
  });
  if (!saveRes.ok) throw new Error("Failed to save updated persona summary");
  return { updated: true, persona: await saveRes.json<PersonaSummary>(), provider: aiResponse.provider };
}

export async function maybeAutoConsolidatePersona(env: Env): Promise<void> {
  try {
    const [persona, shortTermMeta] = await Promise.all([
      stateStub(env).fetch("https://state/persona").then((r) => r.json<PersonaSummary>()),
      stateStub(env).fetch("https://state/memory/short-term?meta=1").then((r) => r.json<{ turns: ChatTurn[]; totalTurns: number }>())
    ]);
    if (shortTermMeta.totalTurns - (persona.turnCountAtLastUpdate || 0) >= 6) {
      await consolidatePersona(env);
    }
  } catch {
    console.error(JSON.stringify({ event: "persona_auto_consolidate_skipped" }));
  }
}
