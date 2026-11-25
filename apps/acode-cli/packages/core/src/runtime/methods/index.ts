import { grantPermissionFullAccess } from "../permission-full-access.js";
import {
  createChildClientPorts,
  ensureSessionPersistedForExternalActivity,
  getActiveTurnInfo,
  getContextBuilder,
  getMode,
  getPendingPermissionRequests,
  getPlanEnabled,
  getProjectId,
  getProjection,
  getSessionEventStore,
  getSessionId,
  getSessionModelSelection,
  getSessionShellSelection,
  getToolExecutor,
  getToolRegistry,
  getTools,
  initializeSessionShellEnvironmentIfNeeded,
  invalidateToolCache,
  notifyExternalChildSessionEvent,
  setExecutionState,
  setSessionModelSelection,
  setWorkingDirectory,
  subscribeEvents,
  updateConfig,
} from "./config.js";
import { getConcurrencyDiagnostics } from "./concurrency-diagnostics.js";
import { recordUserInputAutoResolutionUpdate } from "./interaction-auto-resolution.js";
import { recordDynamicWorkflowRunProgress } from "./dynamic-workflow-run-progress.js";
import { recordSwarmPlanProgress } from "./swarm-plan-progress.js";
import { trackResumedDynamicWorkflowRun } from "./dynamic-workflow-run-track.js";
import { startSavedWorkflowRun } from "./dynamic-workflow-run-start.js";
import { amendWorkflowRunSettings } from "./dynamic-workflow-run-settings.js";
import {
  beginActiveTurn,
  clearAllPendingInputs,
  completeExternalQueueDrain,
  createPendingInputId,
  discardHeldPendingInputById,
  discardPendingInput,
  discardPersistedPendingSteerInputs,
  drainPendingInput,
  editPendingInputById,
  emitModeChanged,
  emitModelSelected,
  enqueueDeferredInput,
  fallbackPendingGuidesToQueue,
  finishActiveTurn,
  hasInlineGuidePendingInput,
  hasPendingInput,
  markPendingInputPromoting,
  rejectTurnSteer,
  releasePendingInputReservation,
  releaseTurnStart,
  removePendingInputById,
  reorderPendingInput,
  reservePendingInputById,
  reserveTurnStart,
  setFollowupMode,
  setQueueAutoDrain,
  steerTurn,
} from "./steering.js";
import {
  enqueueBackgroundTaskNotification,
  sealBackgroundTaskNotifications,
} from "./background-notifications.js";
import { drainPendingRuntimeCommandsForActiveLoop } from "./runtime-command-active-loop.js";
import { enqueueSubagentMessage } from "./subagent-messages.js";
import {
  acquireForegroundPromotionLease,
  drainRuntimeCommandQueue,
  enqueueRuntimeCommand,
  getActiveForegroundExecutionId,
  hasActiveOrQueuedTurnWork,
  releaseForegroundPromotionLease,
  stopActiveForegroundExecution,
} from "./runtime-command-queue.js";
import { hasResidencyBlockingWork, trackResidencyBlockingWork } from "./residency.js";
import { createDefaultSubagentPort } from "./subagent.js";
import {
  createConfigOnlyContextSnapshot,
  createContextBuilderFromSnapshot,
  discoverSkillsForContext,
  ensureContextInitialized,
  extractToolCallsFromResult,
  getSkillCatalog,
  initializeMessageHistoryFromContext,
  loadProjectMemoryRoot,
  logMemorySkipped,
  shouldStreamModelText,
} from "./context.js";
import { injectPluginReferenceReminderFromTurn } from "./plugin-reference.js";
import { initializeMcp, startMcpStartup } from "./mcp.js";
import { runModelTextRequest } from "./model.js";
import { emitModelStreamingEvent } from "./model-streaming-event.js";
import { createModelStatusSink, logModelNetworkStatus } from "./model-status.js";
import {
  buildContextUsageBreakdownFromSnapshot,
  buildContextUsageCategory,
  buildContextUsageSnapshot,
  buildMessageRoleBreakdown,
  buildModelMessageTailDiagnostics,
  buildSkillUsageDetails,
  buildToolUsageDetail,
  estimatedMetric,
  estimatedMetricFromKnown,
  logContextUsageSnapshot,
  logModelRequestSteeringContext,
  sumMetrics,
} from "./context-usage.js";
import { injectTargetStateIntoMessageHistory, readSessionTargetForContext, readSessionTodosForContext, resumeFromStore, toScheduleState } from "./resume.js";
import {
  accountTargetTurnCompletion,
  activatePausedTargetAfterResume,
  continueActiveTargetIfIdle,
  finishTargetTurnAccounting,
  heartbeatTargetTurnAccounting,
  pauseActiveTargetForCancellation,
  recordTargetChanged,
  startTargetTurnAccounting,
  targetContinuationCandidate,
} from "./target.js";
import { recordGoalStateChangeReminder } from "./goal-state-reminder.js";
import { continueActiveTargetLoop } from "./target-continuation-loop.js";
import {
  injectHookAdditionalContextIntoMessageHistory,
  runSessionStartHooks,
  runStopHooks,
  runUserPromptSubmitHooks,
  shouldContinueAfterStopHooks,
} from "./hooks.js";
import { executeTurn, executeTurnCommand } from "./turn.js";
import { admitPrompt } from "./prompt-admission.js";
import { autoCompactIfNeeded, executeManualCompact, reactiveCompactAfterContextExceeded } from "./compact.js";
import { microcompactIfNeeded } from "./microcompact.js";
import { compactActiveConversation } from "./compact-active.js";
import { executeRewindCommand, finishUnavailableRewind, formatRewindStatus, rewindWorkspaceToCheckpoint } from "./rewind.js";
import { rewindCascadeToMessage, rewindConversationToMessage, rewindToMessage, rewindWorkspaceToMessage } from "./rewind-message.js";
import { copySessionMessagesForFork, forkWorkspaceFromCheckpoint, listWorkspaceCheckpoints, loadCheckpointMessagePreviews, restoreWorkspaceCheckpointArtifact } from "./workspace-checkpoints.js";
import {
  createSelectionSideConversation,
  forkConversationBeforeMessage,
  forkStableConversationAtMessage,
} from "./session-fork.js";
import { applyWorkspaceFileRewind, previewWorkspaceFileRewind } from "./file-rewind.js";
import { emitFileMutationCheckpoint, emitPermissionRequest, emitToolScheduledEvents, executeTools, resolvePermission, scheduleTools } from "./tools.js";
import {
  cancelBackgroundTask,
  cancelRunningRuntimeBackgroundTasks,
  hasRunningBackgroundTasks,
  stopBackgroundTask,
  stopInFlightSubagentTasks,
} from "./background.js";
import { buildBackgroundTaskPayload } from "./background.js";
import { readBackgroundBashOutput } from "./background-bash-output.js";
import { appendEvent, createEvent, ensureSessionPersisted, isSessionPersisted, notifyEventSinks } from "./events.js";
import { buildCompactTimelinePayload, finishCompactTimelineFailure, persistCompactSummary, persistCompactTimeline, recoverInterruptedCompactTimelines } from "./compact-persistence.js";
import { recordExternalUserPrompt } from "./control-only-turn.js";
import {
  persistAssistantMessage,
  persistMessage,
  persistPart,
  persistSyntheticUserNotice,
  persistSyntheticUserNoticeForSession,
  persistUserPrompt,
  rebuildProjection,
} from "./message-persistence.js";
import {
  persistAssistantTimelinePartForSession,
  persistPendingModelChangeTimeline,
  persistPendingWorktreeCreationTimeline,
  recordPendingModelChange,
  recordPendingWorktreeCreation,
} from "./timeline-persistence.js";
import { generateWorkspaceText, testModelConnectivity } from "./workspace-generate-text.js";
import { maybeStartGoalSummaryTitleGeneration } from "./goal-summary-title.js";
import { maybeStartSessionTitleGenerationFromExternalInput } from "./session-title.js";
import { setCustomSessionTitle } from "./session-title.js";
import {
  drainMemoryExtractions,
  isProjectMemoryEnabled,
} from "../helpers/project-memory-extraction.js";
import { installAutoResumeRuntimeMethods } from "../auto-resume/runtime-api.js";
import { installTeamWakeRuntimeMethods } from "../team-wake/runtime-api.js";
import {
  getContextComposition,
  markContextCompositionChanged,
  subscribeContextCompositionChanged,
} from "../context-composition/index.js";

type AgentRuntimeConstructor = { prototype: object };

export function installAgentRuntimeMethods(ctor: AgentRuntimeConstructor): void {
  const proto = ctor.prototype as Record<string, unknown>;
  proto.updateConfig = updateConfig;
  proto.setExecutionState = setExecutionState;
  proto.grantPermissionFullAccess = grantPermissionFullAccess;
  proto.initializeSessionShellEnvironmentIfNeeded = initializeSessionShellEnvironmentIfNeeded;
  proto.getSessionShellSelection = getSessionShellSelection;
  proto.getMode = getMode;
  proto.getPlanEnabled = getPlanEnabled;
  proto.getSessionModelSelection = getSessionModelSelection;
  proto.setSessionModelSelection = setSessionModelSelection;
  proto.getProjectId = getProjectId;
  proto.setWorkingDirectory = setWorkingDirectory;
  proto.ensureSessionPersistedForExternalActivity = ensureSessionPersistedForExternalActivity;
  proto.maybeStartSessionTitleGenerationFromExternalInput =
    maybeStartSessionTitleGenerationFromExternalInput;
  proto.setCustomSessionTitle = setCustomSessionTitle;
  proto.maybeStartGoalSummaryTitleGeneration = maybeStartGoalSummaryTitleGeneration;
  proto.testModelConnectivity = testModelConnectivity;
  proto.recordExternalUserPrompt = recordExternalUserPrompt;
  proto.getActiveTurnInfo = getActiveTurnInfo;
  proto.getConcurrencyDiagnostics = getConcurrencyDiagnostics;
  proto.getTools = getTools;
  proto.invalidateToolCache = invalidateToolCache;
  proto.getToolRegistry = getToolRegistry;
  proto.getToolExecutor = getToolExecutor;
  proto.subscribeEvents = subscribeEvents;
  proto.getSessionEventStore = getSessionEventStore;
  proto.notifyExternalChildSessionEvent = notifyExternalChildSessionEvent;
  proto.createChildClientPorts = createChildClientPorts;
  proto.getContextBuilder = getContextBuilder;
  proto.getPendingPermissionRequests = getPendingPermissionRequests;
  proto.recordUserInputAutoResolutionUpdate = recordUserInputAutoResolutionUpdate;
  proto.recordDynamicWorkflowRunProgress = recordDynamicWorkflowRunProgress;
  proto.recordSwarmPlanProgress = recordSwarmPlanProgress;
  proto.trackResumedDynamicWorkflowRun = trackResumedDynamicWorkflowRun;
  proto.startSavedWorkflowRun = startSavedWorkflowRun;
  proto.amendWorkflowRunSettings = amendWorkflowRunSettings;
  proto.getProjection = getProjection;
  proto.getSessionId = getSessionId;
  proto.enqueueDeferredInput = enqueueDeferredInput;
  proto.steerTurn = steerTurn;
  proto.beginActiveTurn = beginActiveTurn;
  proto.reserveTurnStart = reserveTurnStart;
  proto.releaseTurnStart = releaseTurnStart;
  proto.finishActiveTurn = finishActiveTurn;
  proto.createPendingInputId = createPendingInputId;
  proto.rejectTurnSteer = rejectTurnSteer;
  proto.hasPendingInput = hasPendingInput;
  proto.hasInlineGuidePendingInput = hasInlineGuidePendingInput;
  proto.fallbackPendingGuidesToQueue = fallbackPendingGuidesToQueue;
  proto.drainPendingInput = drainPendingInput;
  proto.enqueueRuntimeCommand = enqueueRuntimeCommand;
  proto.drainRuntimeCommandQueue = drainRuntimeCommandQueue;
  proto.hasActiveOrQueuedTurnWork = hasActiveOrQueuedTurnWork;
  proto.hasResidencyBlockingWork = hasResidencyBlockingWork;
  proto.trackResidencyBlockingWork = trackResidencyBlockingWork;
  proto.acquireForegroundPromotionLease = acquireForegroundPromotionLease;
  proto.getActiveForegroundExecutionId = getActiveForegroundExecutionId;
  proto.releaseForegroundPromotionLease = releaseForegroundPromotionLease;
  proto.stopActiveForegroundExecution = stopActiveForegroundExecution;
  proto.enqueueBackgroundTaskNotification = enqueueBackgroundTaskNotification;
  proto.enqueueSubagentMessage = enqueueSubagentMessage;
  proto.drainPendingRuntimeCommandsForActiveLoop = drainPendingRuntimeCommandsForActiveLoop;
  proto.sealBackgroundTaskNotifications = sealBackgroundTaskNotifications;
  proto.discardPendingInput = discardPendingInput;
  proto.removePendingInputById = removePendingInputById;
  proto.reservePendingInputById = reservePendingInputById;
  proto.markPendingInputPromoting = markPendingInputPromoting;
  proto.releasePendingInputReservation = releasePendingInputReservation;
  proto.editPendingInputById = editPendingInputById;
  proto.reorderPendingInput = reorderPendingInput;
  proto.setQueueAutoDrain = setQueueAutoDrain;
  proto.completeExternalQueueDrain = completeExternalQueueDrain;
  proto.setFollowupMode = setFollowupMode;
  proto.emitModelSelected = emitModelSelected;
  proto.emitModeChanged = emitModeChanged;
  proto.discardPersistedPendingSteerInputs = discardPersistedPendingSteerInputs;
  proto.discardHeldPendingInputById = discardHeldPendingInputById;
  proto.clearAllPendingInputs = clearAllPendingInputs;
  proto.createDefaultSubagentPort = createDefaultSubagentPort;
  proto.ensureContextInitialized = ensureContextInitialized;
  proto.getSkillCatalog = getSkillCatalog;
  proto.createContextBuilderFromSnapshot = createContextBuilderFromSnapshot;
  proto.loadProjectMemoryRoot = loadProjectMemoryRoot;
  proto.logMemorySkipped = logMemorySkipped;
  proto.injectPluginReferenceReminderFromTurn = injectPluginReferenceReminderFromTurn;
  proto.initializeMcp = initializeMcp;
  proto.startMcpStartup = startMcpStartup;
  proto.discoverSkillsForContext = discoverSkillsForContext;
  proto.createConfigOnlyContextSnapshot = createConfigOnlyContextSnapshot;
  proto.initializeMessageHistoryFromContext = initializeMessageHistoryFromContext;
  proto.extractToolCallsFromResult = extractToolCallsFromResult;
  proto.shouldStreamModelText = shouldStreamModelText;
  proto.runModelTextRequest = runModelTextRequest;
  proto.emitModelStreamingEvent = emitModelStreamingEvent;
  proto.createModelStatusSink = createModelStatusSink;
  proto.logModelNetworkStatus = logModelNetworkStatus;
  proto.logContextUsageSnapshot = logContextUsageSnapshot;
  proto.logModelRequestSteeringContext = logModelRequestSteeringContext;
  proto.buildModelMessageTailDiagnostics = buildModelMessageTailDiagnostics;
  proto.buildContextUsageSnapshot = buildContextUsageSnapshot;
  proto.getContextComposition = getContextComposition;
  proto.subscribeContextCompositionChanged = subscribeContextCompositionChanged;
  proto.markContextCompositionChanged = markContextCompositionChanged;
  proto.buildContextUsageBreakdownFromSnapshot = buildContextUsageBreakdownFromSnapshot;
  proto.buildContextUsageCategory = buildContextUsageCategory;
  proto.buildToolUsageDetail = buildToolUsageDetail;
  proto.buildSkillUsageDetails = buildSkillUsageDetails;
  proto.buildMessageRoleBreakdown = buildMessageRoleBreakdown;
  proto.estimatedMetric = estimatedMetric;
  proto.estimatedMetricFromKnown = estimatedMetricFromKnown;
  proto.sumMetrics = sumMetrics;
  proto.toScheduleState = toScheduleState;
  proto.resumeFromStore = resumeFromStore;
  proto.readSessionTodosForContext = readSessionTodosForContext;
  proto.readSessionTargetForContext = readSessionTargetForContext;
  proto.injectTargetStateIntoMessageHistory = injectTargetStateIntoMessageHistory;
  proto.recordTargetChanged = recordTargetChanged;
  proto.recordGoalStateChangeReminder = recordGoalStateChangeReminder;
  proto.continueActiveTargetIfIdle = continueActiveTargetIfIdle;
  proto.continueActiveTargetLoop = continueActiveTargetLoop;
  proto.targetContinuationCandidate = targetContinuationCandidate;
  proto.accountTargetTurnCompletion = accountTargetTurnCompletion;
  proto.startTargetTurnAccounting = startTargetTurnAccounting;
  proto.heartbeatTargetTurnAccounting = heartbeatTargetTurnAccounting;
  proto.finishTargetTurnAccounting = finishTargetTurnAccounting;
  proto.pauseActiveTargetForCancellation = pauseActiveTargetForCancellation;
  proto.activatePausedTargetAfterResume = activatePausedTargetAfterResume;
  proto.runSessionStartHooks = runSessionStartHooks;
  proto.runUserPromptSubmitHooks = runUserPromptSubmitHooks;
  proto.runStopHooks = runStopHooks;
  proto.injectHookAdditionalContextIntoMessageHistory =
    injectHookAdditionalContextIntoMessageHistory;
  proto.shouldContinueAfterStopHooks = shouldContinueAfterStopHooks;
  proto.executeTurn = executeTurn;
  proto.admitPrompt = admitPrompt;
  proto.executeTurnCommand = executeTurnCommand;
  proto.executeManualCompact = executeManualCompact;
  proto.autoCompactIfNeeded = autoCompactIfNeeded;
  proto.microcompactIfNeeded = microcompactIfNeeded;
  proto.reactiveCompactAfterContextExceeded = reactiveCompactAfterContextExceeded;
  proto.compactActiveConversation = compactActiveConversation;
  proto.executeRewindCommand = executeRewindCommand;
  proto.formatRewindStatus = formatRewindStatus;
  proto.rewindWorkspaceToCheckpoint = rewindWorkspaceToCheckpoint;
  proto.rewindToMessage = rewindToMessage;
  proto.rewindCascadeToMessage = rewindCascadeToMessage;
  proto.rewindConversationToMessage = rewindConversationToMessage;
  proto.rewindWorkspaceToMessage = rewindWorkspaceToMessage;
  proto.finishUnavailableRewind = finishUnavailableRewind;
  proto.restoreWorkspaceCheckpointArtifact = restoreWorkspaceCheckpointArtifact;
  proto.copySessionMessagesForFork = copySessionMessagesForFork;
  proto.listWorkspaceCheckpoints = listWorkspaceCheckpoints;
  proto.forkWorkspaceFromCheckpoint = forkWorkspaceFromCheckpoint;
  proto.forkStableConversationAtMessage = forkStableConversationAtMessage;
  proto.createSelectionSideConversation = createSelectionSideConversation;
  proto.forkConversationBeforeMessage = forkConversationBeforeMessage;
  proto.loadCheckpointMessagePreviews = loadCheckpointMessagePreviews;
  proto.previewWorkspaceFileRewind = previewWorkspaceFileRewind;
  proto.applyWorkspaceFileRewind = applyWorkspaceFileRewind;
  proto.scheduleTools = scheduleTools;
  proto.executeTools = executeTools;
  proto.emitToolScheduledEvents = emitToolScheduledEvents;
  proto.emitFileMutationCheckpoint = emitFileMutationCheckpoint;
  proto.emitPermissionRequest = emitPermissionRequest;
  proto.resolvePermission = resolvePermission;
  proto.readBackgroundBashOutput = readBackgroundBashOutput;
  proto.cancelBackgroundTask = cancelBackgroundTask;
  proto.stopBackgroundTask = stopBackgroundTask;
  proto.cancelRunningRuntimeBackgroundTasks = cancelRunningRuntimeBackgroundTasks;
  proto.stopInFlightSubagentTasks = stopInFlightSubagentTasks;
  proto.hasRunningBackgroundTasks = hasRunningBackgroundTasks;
  proto.buildBackgroundTaskPayload = buildBackgroundTaskPayload;
  proto.createEvent = createEvent;
  proto.appendEvent = appendEvent;
  proto.notifyEventSinks = notifyEventSinks;
  proto.ensureSessionPersisted = ensureSessionPersisted;
  proto.isSessionPersisted = isSessionPersisted;
  proto.buildCompactTimelinePayload = buildCompactTimelinePayload;
  proto.persistCompactTimeline = persistCompactTimeline;
  proto.finishCompactTimelineFailure = finishCompactTimelineFailure;
  proto.recoverInterruptedCompactTimelines = recoverInterruptedCompactTimelines;
  proto.persistCompactSummary = persistCompactSummary;
  proto.persistUserPrompt = persistUserPrompt;
  proto.recordPendingModelChange = recordPendingModelChange;
  proto.persistPendingModelChangeTimeline = persistPendingModelChangeTimeline;
  proto.persistPendingWorktreeCreationTimeline = persistPendingWorktreeCreationTimeline;
  proto.recordPendingWorktreeCreation = recordPendingWorktreeCreation;
  proto.persistSyntheticUserNotice = persistSyntheticUserNotice;
  proto.persistSyntheticUserNoticeForSession = persistSyntheticUserNoticeForSession;
  proto.persistAssistantTimelinePartForSession = persistAssistantTimelinePartForSession;
  proto.persistAssistantMessage = persistAssistantMessage;
  proto.persistMessage = persistMessage;
  proto.persistPart = persistPart;
  proto.rebuildProjection = rebuildProjection;
  proto.generateWorkspaceText = generateWorkspaceText;
  proto.drainMemoryExtractions = drainMemoryExtractions;
  proto.isProjectMemoryEnabled = isProjectMemoryEnabled;
  installAutoResumeRuntimeMethods(proto);
  installTeamWakeRuntimeMethods(proto);
}
