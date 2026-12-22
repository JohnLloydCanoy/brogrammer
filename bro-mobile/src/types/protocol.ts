export type CommandMode = "shell" | "agent";
export type AgentMode = "safe" | "auto";
export type OutputStream = "stdout" | "stderr" | "agent";
export type FileChangeStatus = "modified" | "added" | "deleted";
export type EffortLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface OrchestratorConfig {
  planner?: string;
  executor?: string;
}

export interface ModelOption {
  id: string;
  display_name: string;
}

export interface ModelsResponse {
  fetched_at: string;
  models: ModelOption[];
}

export interface UsageWindow {
  remaining_percent: number;
  reset_at?: string | null;
}

export interface UsageBucket {
  group: string;
  five_hour: UsageWindow | null;
  weekly: UsageWindow | null;
}

export interface UsageResponse {
  fetched_at: string;
  buckets: UsageBucket[];
}

export type SlashCommandSource = "builtin" | "workspace" | "user" | "plugin";
export type SlashCommandKind = "command" | "skill";
export type SkillScope = "workspace" | "user";

export interface SlashCommandItem {
  name: string;
  trigger: string;
  description: string;
  source: SlashCommandSource;
  kind: SlashCommandKind;
  editable: boolean;
  plugin?: string;
}

export interface CommandsResponse {
  fetched_at: string;
  commands: SlashCommandItem[];
}

export interface CreateSkillRequest {
  name: string;
  description: string;
  instructions: string;
  scope: SkillScope;
  overwrite?: boolean;
}

export interface CreateSkillResponse {
  command: SlashCommandItem;
  path: string;
}

export type TerminalProvider = "shell" | "agy" | "claude" | "codex";

export interface DiscoveryBeacon {
  v: 1;
  app: "brogrammer";
  host_id: string;
  host_name: string;
  project_id: string;
  project_name: string;
  ip: string;
  ips?: string[];
  port: number;
  session_boot_id: string;
  ts: number;
  auth_tag: string;
}

export interface PairExchangeRequest {
  pin: string;
  device_name?: string;
}

export interface PairExchangeResponse {
  key: string;
  host_id: string;
  project_id: string;
  project_name: string;
  session_boot_id: string;
  sessions: SessionRecord[];
}

export interface TerminalTabInfo {
  tab_id: string;
  title: string;
  shell: string;
  provider: TerminalProvider;
  status: "running" | "exited";
  exit_code?: number | null;
  cols: number;
  rows: number;
  created_at: string;
}

export interface TerminalsResponse {
  terminals: TerminalTabInfo[];
}

export interface PairingQR {
  ip: string;
  ips?: string[];
  port: number;
  key: string;
}

export interface SessionRecord {
  conversation_id: string;
  created_at: string;
  updated_at: string;
  last_prompt?: string;
}

export interface HealthResponse {
  status: "ok";
  session_boot_id: string;
}

export interface PairVerifyResponse {
  host_id?: string;
  project_id?: string;
  project_name: string;
  session_boot_id: string;
  sessions: SessionRecord[];
}

export interface SessionsResponse {
  sessions: SessionRecord[];
}

export interface ContextMapResponse {
  project_root: string;
  generated_at: string;
  files: string[];
}

export interface CommandMessage {
  type: "command";
  task_id: string;
  mode: CommandMode;
  agent_mode: AgentMode;
  text: string;
  conversation_id?: string;
  tab_id?: string;
  model?: string;
  effort?: EffortLevel;
  orchestrator?: OrchestratorConfig;
}

export interface ConfirmResponseMessage {
  type: "confirm_response";
  action_id: string;
  approved: boolean;
}

export interface RevertChangesMessage {
  type: "revert_changes";
  task_id: string;
}

export interface CancelMessage {
  type: "cancel";
  task_id: string;
  tab_id?: string;
}

export interface EndSessionMessage {
  type: "end_session";
}

export type ClientLogLevel = "info" | "warn" | "error";
export type ClientLogSource =
  | "stt"
  | "llm"
  | "voice"
  | "model"
  | "ui"
  | "network"
  | "storage";

export interface ClientLogMessage {
  type: "client_log";
  level: ClientLogLevel;
  source: ClientLogSource;
  message: string;
  timestamp?: string;
}

export interface ResumeStreamMessage {
  type: "resume_stream";
  last_seq: number;
  tab_id?: string;
}

export interface CreateTerminalMessage {
  type: "create_terminal";
  title?: string;
  cols?: number;
  rows?: number;
}

export interface RestartTerminalMessage {
  type: "restart_terminal";
  tab_id: string;
  cols?: number;
  rows?: number;
}

export interface CloseTerminalMessage {
  type: "close_terminal";
  tab_id: string;
}

export interface TerminalInputMessage {
  type: "terminal_input";
  tab_id: string;
  data: string;
}

export interface TerminalResizeMessage {
  type: "terminal_resize";
  tab_id: string;
  cols: number;
  rows: number;
}

export type WsClientMessage =
  | CommandMessage
  | ConfirmResponseMessage
  | RevertChangesMessage
  | CancelMessage
  | EndSessionMessage
  | ResumeStreamMessage
  | ClientLogMessage
  | CreateTerminalMessage
  | RestartTerminalMessage
  | CloseTerminalMessage
  | TerminalInputMessage
  | TerminalResizeMessage;

export interface EditedFile {
  path: string;
  status: FileChangeStatus;
}

export interface AckMessage {
  type: "ack";
  seq: number;
  task_id: string;
  tab_id?: string;
  session_boot_id: string;
}

export interface OutputChunkMessage {
  type: "output_chunk";
  seq: number;
  task_id: string;
  tab_id?: string;
  stream: OutputStream;
  data: string;
}

export interface ConfirmRequestMessage {
  type: "confirm_request";
  seq: number;
  task_id: string;
  tab_id?: string;
  action_id: string;
  reason: string;
  expires_in_sec: number;
}

export interface EditSummaryMessage {
  type: "edit_summary";
  seq: number;
  task_id: string;
  conversation_id: string;
  files: EditedFile[];
  summary: string;
  pre_dirty_warning?: string;
}

export interface RevertResultMessage {
  type: "revert_result";
  seq: number;
  task_id: string;
  reverted: boolean;
  message: string;
}

export interface DoneMessage {
  type: "done";
  seq: number;
  task_id: string;
  tab_id?: string;
  exit_code: number;
  plan_document?: string;
}

export interface ErrorMessage {
  type: "error";
  seq: number;
  task_id?: string;
  tab_id?: string;
  message: string;
}

export interface SessionEndedMessage {
  type: "session_ended";
  seq: number;
}

export interface TerminalListMessage {
  type: "terminal_list";
  seq: number;
  terminals: TerminalTabInfo[];
}

export interface TerminalOutputMessage {
  type: "terminal_output";
  seq: number;
  tab_id: string;
  data: string;
}

export interface TerminalProviderChangedMessage {
  type: "terminal_provider_changed";
  seq: number;
  tab_id: string;
  provider: TerminalProvider;
}

export interface TerminalExitedMessage {
  type: "terminal_exited";
  seq: number;
  tab_id: string;
  exit_code: number;
}

export interface TerminalClosedMessage {
  type: "terminal_closed";
  seq: number;
  tab_id: string;
}

export type WsServerMessage =
  | AckMessage
  | OutputChunkMessage
  | ConfirmRequestMessage
  | EditSummaryMessage
  | RevertResultMessage
  | DoneMessage
  | ErrorMessage
  | SessionEndedMessage
  | TerminalListMessage
  | TerminalOutputMessage
  | TerminalProviderChangedMessage
  | TerminalExitedMessage
  | TerminalClosedMessage;
