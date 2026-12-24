export type AgentMode = "career" | "outsourcing" | "portfolio";

export type MemoryCategory =
  | "identity"
  | "professional_profile"
  | "technical_skills"
  | "certificates"
  | "education"
  | "work_history"
  | "projects"
  | "portfolio"
  | "career_preferences"
  | "salary_preferences"
  | "communication_style"
  | "negotiation_rules"
  | "client_leads"
  | "job_applications"
  | "service_packages"
  | "project_history";

export type MemoryScope = "career" | "clients" | "services" | "applications" | "projects" | "profile";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  scope?: MemoryScope;
  content: string;
  source?: string;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalProfile {
  name: string;
  location: string;
  languages: string[];
  primaryTracks: string[];
  skills: string[];
  minimumMonthlySalaryBDT: number;
  maximumMonthlySalaryBDT: number;
  minimumProjectValueBDT: number;
  preferredChannels: string[];
  targetMarkets: string[];
  portfolioProjects: Array<{ name: string; url?: string; summary: string }>;
}

export interface JobOpportunity {
  id: string;
  title: string;
  organization?: string;
  location?: string;
  url?: string;
  source: string;
  salaryText?: string;
  remote: boolean;
  description?: string;
  score?: number;
  discoveredAt: string;
}

export type OpportunityKind = "employment" | "contract" | "client" | "outsourcing";

export interface OpportunityRecord extends JobOpportunity {
  kind: OpportunityKind;
  normalizedUrl?: string;
  score: number;
  status: "new" | "shortlisted" | "contacted" | "applied" | "interview" | "won" | "rejected" | "archived";
  notes?: string;
  projectValueBDT?: number;
  durationDays?: number;
  qualityFlags?: string[];
  lastReviewedAt?: string;
  reviewedModes?: AgentMode[];
  updatedAt?: string;
}

export type ApplicationStage = "review" | "shortlisted" | "drafted" | "contacted" | "applied" | "interview" | "negotiation" | "offer" | "accepted" | "rejected" | "withdrawn";

export interface ApplicationRecord {
  id: string;
  opportunityId: string;
  stage: ApplicationStage;
  cvDocumentId?: string;
  coverLetterDocumentId?: string;
  notes?: string;
  nextActionAt?: string;
  lastReminderDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DraftPackage {
  subject: string;
  emailBody: string;
  coverLetter: string;
  recommendedCvChanges: string[];
  factsUsed: string[];
  provider: string;
  requestId: string;
}

export interface ProposalDraft {
  title: string;
  executiveSummary: string;
  scope: string[];
  deliverables: string[];
  milestones: Array<{ name: string; duration: string; acceptance: string }>;
  assumptions: string[];
  exclusions: string[];
  pricingNote: string;
  clientQuestions: string[];
  reviewWarnings: string[];
  provider: string;
  requestId: string;
}

export interface PortfolioDraft {
  projectName: string;
  headline: string;
  summary: string;
  problem: string;
  role: string;
  solution: string[];
  verifiedOutcomes: string[];
  technologies: string[];
  unknownsToConfirm: string[];
  provider: string;
  requestId: string;
}

export interface ServicePackage {
  id: string;
  name: string;
  description: string;
  deliverables: string[];
  minimumPriceBDT: number;
  targetMarkets: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NegotiationPolicy {
  minimumMonthlySalaryBDT: number;
  minimumProjectValueBDT: number;
  minimumProjectDurationDays: number;
  allowedTopics: string[];
  requireApprovalFor: string[];
}

export type CommunicationChannel = "telegram" | "whatsapp" | "email";
export type CommunicationStatus = "draft" | "approved" | "sending" | "sent" | "failed" | "rejected";

export interface CommunicationRecord {
  id: string;
  channel: CommunicationChannel;
  recipient: string;
  subject?: string;
  body: string;
  relatedOpportunityId?: string;
  relatedApplicationId?: string;
  attachmentDocumentIds?: string[];
  externalMessageId?: string;
  externalThreadId?: string;
  inReplyToMessageId?: string;
  status: CommunicationStatus;
  createdAt: string;
  approvedAt?: string;
  sentAt?: string;
  error?: string;
}

export interface GmailWatcherState {
  processedMessageIds: string[];
  lastCheckedAt?: string;
}

export interface AgentRunRequest {
  mode: AgentMode;
  instruction?: string;
}

export interface Env {
  AI?: Ai;
  AGENT_STATE: DurableObjectNamespace;
  AGENT_ENABLED: string;
  PAID_FAILOVER_ENABLED: string;
  FREE_FALLBACK_A_ENABLED: string;
  FREE_FALLBACK_B_ENABLED: string;
  CLOUDFLARE_DAILY_NEURON_LIMIT: string;
  CLOUDFLARE_SWITCH_THRESHOLD: string;
  CLOUDFLARE_ESTIMATED_NEURONS_PER_REQUEST: string;
  AI_MAX_OUTPUT_TOKENS: string;
  AI_REQUEST_TIMEOUT_MS: string;
  FREE_FALLBACK_A_DAILY_REQUEST_LIMIT?: string;
  FREE_FALLBACK_B_DAILY_REQUEST_LIMIT?: string;
  PAID_PROVIDER_DAILY_REQUEST_LIMIT?: string;
  PAID_DAILY_COST_LIMIT_USD?: string;
  PAID_ESTIMATED_COST_PER_REQUEST_USD?: string;
  MIN_PROJECT_VALUE_BDT: string;
  MIN_MONTHLY_SALARY_BDT: string;
  MAX_MONTHLY_SALARY_BDT: string;
  DEFAULT_TIMEZONE: string;
  REQUIRE_AUTH: string;
  PUBLIC_JOB_FEEDS?: string;
  PAID_PROVIDER_API_KEY?: string;
  FREE_FALLBACK_A_API_KEY?: string;
  FREE_FALLBACK_B_API_KEY?: string;
  FREE_FALLBACK_A_BASE_URL?: string;
  FREE_FALLBACK_A_MODEL?: string;
  FREE_FALLBACK_B_BASE_URL?: string;
  FREE_FALLBACK_B_MODEL?: string;
  PAID_PROVIDER_BASE_URL?: string;
  PAID_PROVIDER_MODEL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  EMAIL_ENABLED: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_GRAPH_API_VERSION?: string;
  WHATSAPP_RECIPIENT_PHONE?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GMAIL_ENABLED?: string;
  GMAIL_REFRESH_TOKEN?: string;
  GMAIL_ALERT_QUERY?: string;
  OPEN_JOB_APIS_ENABLED?: string;
  COMPANION_MAX_SILENCE_HOURS?: string;
  REASONING_PREFER_EXTERNAL?: string;
  VISION_PROVIDER_ENABLED?: string;
  VISION_PROVIDER_BASE_URL?: string;
  VISION_PROVIDER_MODEL?: string;
  VISION_PROVIDER_API_KEY?: string;
  ADMIN_TOKEN?: string;
}

export type DocumentCategory = "resume" | "certificate" | "portfolio" | "contract" | "other";

export interface OpportunityFilterDecision {
  accept: boolean;
  reason?: "scam_spam" | "unpaid" | "expired" | "below_15_percent_floor";
  detail?: string;
  extractedMonthlyBDT?: number;
  withinToleranceZone?: boolean;
}

export interface PrivateDocument {
  id: string;
  key: string;
  name: string;
  contentType: string;
  size: number;
  category: DocumentCategory;
  createdAt: string;
  version?: number;
  previousVersionId?: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  channel?: "telegram" | "dashboard" | "system";
  mode?: AgentMode;
  at?: string;
}

export interface PersonaSummary {
  summary: string;
  communicationStyle: string;
  strengthsAndTraits: string[];
  prioritiesAndBoundaries: string[];
  turnCountAtLastUpdate: number;
  version: number;
  updatedAt: string;
}

export type AITaskType = "chat" | "analysis" | "drafting" | "reasoning" | "persona";

export interface AIRequest {
  mode: AgentMode;
  instruction: string;
  context: string;
  requestId: string;
  taskType?: AITaskType;
  personaSummary?: PersonaSummary;
  conversationHistory?: ChatTurn[];
}

export interface AIResponse {
  text: string;
  provider: string;
  model: string;
  requestId: string;
  fallbackLevel: number;
}

export interface AgentRunRecord {
  id: string;
  mode: AgentMode;
  status: "completed" | "failed" | "skipped";
  startedAt: string;
  finishedAt: string;
  provider?: string;
  fallbackLevel?: number;
  requestId?: string;
  detail?: string;
}

export interface RetentionPolicy {
  runRetentionDays: number;
  auditRetentionDays: number;
  communicationRetentionDays: number;
}

export type AgentJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface AgentJob {
  id: string;
  mode: AgentMode;
  instruction: string;
  status: AgentJobStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  leaseUntil?: number;
  lastError?: string;
}

export type CompanionStatus = "ok" | "warning" | "auth_expired" | "error";

export interface CompanionHeartbeat {
  runnerId: string;
  status: CompanionStatus;
  portals: string[];
  discoveredCount: number;
  savedCount: number;
  discardedCount: number;
  authHealthy: boolean;
  note?: string;
  reportedAt: string;
  lastAlertedAt?: string;
}
