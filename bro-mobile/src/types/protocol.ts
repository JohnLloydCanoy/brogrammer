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
  tls_fp?: string;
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
  tls_fp?: string;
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
  tls_fp?: string;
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

export interface FileContentResponse {
  path: string;
  content: string;
  mime_type: string;
  size_bytes: number;
  encoding?: "utf-8" | "base64";
}

export interface AttachmentUploadRequest {
  filename: string;
  mime_type: string;
  data_base64: string;
}

export interface AttachmentUploadResponse {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  rel_path: string;
}

export interface CommandMessage {
  type: "command";
  task_id: string;
  mode: CommandMode;
  agent_mode: AgentMode;
  text: string;
  attachment_ids?: string[];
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

export interface TerminalChatSubmitMessage {
  type: "terminal_chat_submit";
  tab_id: string;
  text: string;
  attachment_ids?: string[];
  sensitive?: boolean;
}

export interface TerminalSetModelMessage {
  type: "terminal_set_model";
  tab_id: string;
  model?: string;
  display_name?: string;
  effort?: EffortLevel;
  orchestrator?: OrchestratorConfig;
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
  | TerminalResizeMessage
  | TerminalChatSubmitMessage
  | TerminalSetModelMessage;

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
  tab_id?: string;
  conversation_id: string;
  files: EditedFile[];
  summary: string;
  pre_dirty_warning?: string;
}

export interface RevertResultMessage {
  type: "revert_result";
  seq: number;
  task_id: string;
  tab_id?: string;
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
  replace?: boolean;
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

export interface ChatOutputBlock {
  kind: "output";
  format: "markdown" | "plain";
  text: string;
  thought_meta?: string | null;
}

export interface ChatLoadingBlock {
  kind: "loading";
  activity?: string | null;
}

export interface ChatStartupBlock {
  kind: "startup";
  text: string;
}

export interface ChatRawFallbackBlock {
  kind: "raw_fallback";
  text: string;
  reason?: string | null;
}

export type ChatTurnBlock =
  | ChatOutputBlock
  | ChatLoadingBlock
  | ChatStartupBlock
  | ChatRawFallbackBlock;

export interface ChatMeta {
  provider: TerminalProvider;
  is_alternate_buffer: boolean;
  model?: string | null;
  effort?: string | null;
  mode?: string | null;
  notice?: string | null;
}

export interface ChatTurnEntry {
  id: string;
  input: string;
  output: ChatTurnBlock | null;
}

export interface ChatChoiceOption {
  label: string;
  selected?: boolean;
  current?: boolean;
  sequences: string[];
}

export interface ChatChoiceInteraction {
  kind: "choice";
  title: string;
  options: ChatChoiceOption[];
  dismiss_sequence?: string | null;
}

export interface ChatMultiChoiceOption {
  label: string;
  checked: boolean;
  highlighted?: boolean;
  toggle_sequences: string[];
}

export interface ChatMultiChoiceInteraction {
  kind: "multi_choice";
  title: string;
  options: ChatMultiChoiceOption[];
  confirm_sequence: string;
  dismiss_sequence?: string | null;
}

export interface ChatRecurringOption {
  label: string;
  current?: boolean;
  highlighted?: boolean;
  sequences: string[];
}

export interface ChatRecurringControl {
  id: string;
  label: string;
  value: string;
  focused?: boolean;
  prev_sequences: string[];
  next_sequences: string[];
}

export interface ChatRecurringChoiceInteraction {
  kind: "recurring_choice";
  title: string;
  step_label?: string | null;
  options: ChatRecurringOption[];
  controls: ChatRecurringControl[];
  confirm_sequence: string;
  dismiss_sequence?: string | null;
}

export interface ChatWriteInInteraction {
  kind: "write_in";
  title: string;
  prompt_text?: string | null;
  placeholder?: string | null;
  masked: boolean;
  dismiss_sequence?: string | null;
}

export type ChatInteraction =
  | ChatChoiceInteraction
  | ChatMultiChoiceInteraction
  | ChatRecurringChoiceInteraction
  | ChatWriteInInteraction
  | ChatRawFallbackBlock;

export interface TerminalChatState {
  tab_id: string;
  meta: ChatMeta;
  leading_block?: ChatTurnBlock | null;
  turns: ChatTurnEntry[];
  active_interaction?: ChatInteraction | null;
}

export interface TerminalChatStateMessage extends TerminalChatState {
  type: "terminal_chat_state";
  seq: number;
}

export interface TerminalChatPatch {
  tab_id: string;
  meta?: ChatMeta;
  leading_block?: ChatTurnBlock | null;
  upsert_turns?: ChatTurnEntry[];
  active_interaction?: ChatInteraction | null;
}

export interface TerminalChatPatchMessage extends TerminalChatPatch {
  type: "terminal_chat_patch";
  seq: number;
}

export interface TerminalPlanDocumentMessage {
  type: "terminal_plan_document";
  seq: number;
  tab_id: string;
  turn_id: string;
  markdown: string;
  source: "artifact" | "inline";
}

export interface ProjectFilesUpdatedMessage {
  type: "project_files_updated";
  seq: number;
  project: string;
  changed_paths: string[];
  changed_count: number;
  timestamp: string;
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
  | TerminalClosedMessage
  | TerminalChatStateMessage
  | TerminalChatPatchMessage
  | TerminalPlanDocumentMessage
  | ProjectFilesUpdatedMessage;
