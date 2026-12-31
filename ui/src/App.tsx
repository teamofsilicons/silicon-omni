import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Blocks,
  Home,
  MessageSquare,
  RefreshCw,
  Route,
  Users,
} from "lucide-react";
import type { CommandItem } from "@teamofsilicons/silicon-ui/command-palette";
import {
  ToastStack,
  ToastStackProvider,
  useToastStack,
} from "@teamofsilicons/silicon-ui/toast-stack";
import {
  AcpClient,
  type AccountLimitsReport,
  type AccountView,
  type AuthStep,
  type ConnectionState,
  type FsListDirsResult,
  type HealthInfo,
  type InstalledPluginView,
  type ModelEntry,
  type ModelsCatalogReport,
  type PermissionRequestParams,
  type PluginActionDescriptor,
  type ProviderModelCapabilities,
  type CategoriesSyncReport,
  type RequestTrace,
  type RouteResolution,
  type RoutingConfig,
  type RunActionResult,
  type SessionDetail,
  type SessionSummary,
  type WireEntry,
} from "./acp";
import {
  AuthWizardDialog,
  PermissionApprovalDialog,
  PluginActionDialog,
} from "./components/ActionModals";
import { Shell, type TabKey } from "./components/Shell";
import { AccountsPage } from "./pages/AccountsPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PluginsPage } from "./pages/PluginsPage";
import { RequestsPage } from "./pages/RequestsPage";
import { RoutingPage } from "./pages/RoutingPage";
import { SessionsPage, type LiveStreamState } from "./pages/SessionsPage";

function DashboardApp() {
  const { toast } = useToastStack();

  const [tab, setTab] = useState<TabKey>(() => {
    try {
      const saved = window.sessionStorage.getItem("omni.activeTab") as TabKey | null;
      if (saved && ["overview", "plugins", "accounts", "routing", "sessions", "requests"].includes(saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return "overview";
  });
  const [connState, setConnState] = useState<ConnectionState>("connecting");
  const [connLabel, setConnLabel] = useState("Connecting ACP…");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [plugins, setPlugins] = useState<InstalledPluginView[]>([]);
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [modelProviders, setModelProviders] = useState<ProviderModelCapabilities[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [traces, setTraces] = useState<RequestTrace[]>([]);
  const [limits, setLimits] = useState<AccountLimitsReport[]>([]);
  const [routing, setRouting] = useState<RoutingConfig | null>(null);
  const [pollingLimits, setPollingLimits] = useState(false);

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem("omni.selectedSessionId");
    } catch {
      return null;
    }
  });
  const selectedSessionRef = useRef<string | null>(null);
  selectedSessionRef.current = selectedSessionId;

  useEffect(() => {
    try {
      window.sessionStorage.setItem("omni.activeTab", tab);
    } catch {
      // ignore
    }
  }, [tab]);

  useEffect(() => {
    try {
      if (selectedSessionId) {
        window.sessionStorage.setItem("omni.selectedSessionId", selectedSessionId);
      } else {
        window.sessionStorage.removeItem("omni.selectedSessionId");
      }
    } catch {
      // ignore
    }
  }, [selectedSessionId]);

  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(null);
  const [liveStream, setLiveStream] = useState<LiveStreamState>({
    active: false,
    thinking: false,
    thoughtText: "",
    text: "",
    tools: [],
  });
  const [wireLog, setWireLog] = useState<WireEntry[]>([]);

  // Schema-driven Auth Wizard state
  const [authDialog, setAuthDialog] = useState<{
    open: boolean;
    accountId: string | null;
    step: AuthStep | null;
    busy: boolean;
  }>({ open: false, accountId: null, step: null, busy: false });

  // Schema-driven Plugin/Account Action state
  const [actionDialog, setActionDialog] = useState<{
    open: boolean;
    pluginId: string | null;
    accountId: string | null;
    action: PluginActionDescriptor | null;
    result: RunActionResult | null;
    busy: boolean;
  }>({ open: false, pluginId: null, accountId: null, action: null, result: null, busy: false });

  // Bidirectional ACP `session/request_permission` queue
  const [permQueue, setPermQueue] = useState<
    Array<{ params: PermissionRequestParams; resolve: (res: unknown) => void }>
  >([]);

  const clientRef = useRef<AcpClient | null>(null);
  const debounceRef = useRef<number | null>(null);

  const loadSessionDetail = useCallback(async (id: string) => {
    const client = clientRef.current;
    if (!client) return;
    try {
      const data = await client.request<SessionDetail>("_omni/sessions/inspect", {
        sessionId: id,
      });
      setSessionDetail(data);
      if (data.busy && data.inFlight) {
        setLiveStream({
          active: true,
          thinking: data.inFlight.thinking,
          thoughtText: data.inFlight.thought,
          text: data.inFlight.text,
          tools: data.inFlight.tools.map((t) => `${t.name || t.callId} (${t.status})`),
        });
      } else if (!data.busy) {
        setLiveStream({ active: false, thinking: false, thoughtText: "", text: "", tools: [] });
      }
    } catch (e) {
      toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
    }
  }, [toast]);

  const refreshSessionsAndTraces = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    try {
      const [s, t] = await Promise.all([
        client.request<SessionSummary[]>("_omni/sessions/list", {}),
        client.request<RequestTrace[]>("_omni/traces/list", { limit: 150 }),
      ]);
      setSessions(s ?? []);
      setTraces(t ?? []);
      if (selectedSessionRef.current) {
        await loadSessionDetail(selectedSessionRef.current);
      }
    } catch {
      // transient refresh errors are surfaced by full sync
    }
  }, [loadSessionDetail]);

  const refreshAll = useCallback(
    async (pollLimits = false, forceLimits = false) => {
      const client = clientRef.current;
      if (!client) return;
      try {
        const [h, p, a, catalog, s, t, r] = await Promise.all([
          client.request<HealthInfo>("_omni/health", {}),
          client.request<InstalledPluginView[]>("_omni/plugins/list", {}),
          client.request<AccountView[]>("_omni/accounts/list", { includeAuth: true }),
          client.request<ModelsCatalogReport>("_omni/models/catalog", {}),
          client.request<SessionSummary[]>("_omni/sessions/list", {}),
          client.request<RequestTrace[]>("_omni/traces/list", { limit: 150 }),
          client.request<RoutingConfig>("_omni/routing/get", {}),
        ]);
        setHealth(h);
        setPlugins(p ?? []);
        setAccounts(a ?? []);
        setModels(catalog?.models ?? []);
        setModelProviders(catalog?.providers ?? []);
        setSessions(s ?? []);
        setTraces(t ?? []);
        setRouting(r ?? null);
        if (pollLimits) {
          setPollingLimits(true);
          try {
            const lim = await client.request<AccountLimitsReport[]>(
              "_omni/limits/get",
              forceLimits ? { force: true } : {}
            );
            setLimits(lim ?? []);
          } finally {
            setPollingLimits(false);
          }
        }
        if (selectedSessionRef.current) {
          const exists = (s ?? []).some((item) => item.sessionId === selectedSessionRef.current);
          if (exists) {
            await loadSessionDetail(selectedSessionRef.current);
          } else {
            selectedSessionRef.current = null;
            setSelectedSessionId(null);
            setSessionDetail(null);
          }
        }
      } catch (e) {
        toast({
          type: "error",
          title: "ACP sync failed",
          description: e instanceof Error ? e.message : String(e),
        });
      }
    },
    [loadSessionDetail, toast]
  );

  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${window.location.host}/acp`;
    const client = new AcpClient(url, {
      onStatus: (st, label) => {
        setConnState(st);
        setConnLabel(label);
      },
      onWire: (entry) => {
        setWireLog((prev) => [entry, ...prev].slice(0, 100));
      },
      onRequest: (method, params) => {
        if (method === "session/request_permission") {
          return new Promise((resolve) => {
            setPermQueue((prev) => [
              ...prev,
              { params: params as unknown as PermissionRequestParams, resolve },
            ]);
          });
        }
        return Promise.reject(new Error(`unsupported client request: ${method}`));
      },
      onNotification: (method, params) => {
        if (method === "session/update" && params.sessionId === selectedSessionRef.current) {
          const u = (params.update ?? {}) as Record<string, unknown>;
          const kind = String(u.sessionUpdate ?? "");
          setLiveStream((prev) => {
            if (kind === "agent_message_chunk") {
              const content = u.content as { type?: string; text?: string } | undefined;
              if (content?.type === "text") {
                return {
                  ...prev,
                  active: true,
                  thinking: false,
                  text: prev.text + (content.text ?? ""),
                };
              }
            } else if (kind === "agent_thought_chunk") {
              const content = u.content as { type?: string; text?: string } | undefined;
              const delta = content?.type === "text" ? (content.text ?? "") : "";
              return {
                ...prev,
                active: true,
                thinking: true,
                thoughtText: prev.thoughtText + delta,
              };
            } else if (kind === "tool_call") {
              return {
                ...prev,
                active: true,
                tools: [...prev.tools, `${String(u.title ?? "tool")} (running)`],
              };
            } else if (kind === "tool_call_update" && u.status) {
              return {
                ...prev,
                active: true,
                tools: [
                  ...prev.tools,
                  `${String(u.title ?? u.toolCallId ?? "tool")} (${String(u.status)})`,
                ],
              };
            }
            return prev;
          });
          return;
        }
        if (method === "_omni/event") {
          const ev = params.event as { session_id?: string; type?: string } | undefined;
          if (params.kind === "session_event" && ev?.session_id === selectedSessionRef.current) {
            if (ev.type === "turn_end") {
              setLiveStream({ active: false, thinking: false, thoughtText: "", text: "", tools: [] });
            }
            if (selectedSessionRef.current) {
              void loadSessionDetail(selectedSessionRef.current);
            }
            return;
          }
          const scope = typeof params.scope === "string" ? params.scope : "";
          if (debounceRef.current != null) {
            window.clearTimeout(debounceRef.current);
          }
          debounceRef.current = window.setTimeout(() => {
            debounceRef.current = null;
            if (scope === "sessions" || params.kind === "session_event") {
              void refreshSessionsAndTraces();
            } else {
              void refreshAll(false);
            }
          }, 300);
        }
      },
      onReconnected: () => {
        void refreshAll(true, false);
      },
    });
    clientRef.current = client;
    void client.connect().then(() => refreshAll(true, false)).catch(() => {});
    return () => {
      if (debounceRef.current != null) window.clearTimeout(debounceRef.current);
      client.disconnect();
    };
  }, [loadSessionDetail, refreshAll, refreshSessionsAndTraces]);

  const executePluginAction = async (
    pluginId: string,
    action: PluginActionDescriptor,
    accountId: string | null,
    payload: Record<string, unknown>
  ) => {
    const client = clientRef.current;
    if (!client) return;
    setActionDialog((prev) => ({ ...prev, busy: true }));
    try {
      const res = await client.request<RunActionResult>("_omni/plugins/run_action", {
        pluginId,
        actionId: action.id,
        accountId,
        payload,
      });
      toast({
        type: res.ok ? "success" : "warning",
        title: res.message || `Ran ${action.label}`,
      });
      if (res.data != null) {
        setActionDialog({
          open: true,
          pluginId,
          accountId,
          action,
          result: res,
          busy: false,
        });
      } else {
        setActionDialog({
          open: false,
          pluginId: null,
          accountId: null,
          action: null,
          result: null,
          busy: false,
        });
      }
      await refreshAll(true);
    } catch (e) {
      toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
      setActionDialog((prev) => ({ ...prev, busy: false }));
    }
  };

  const handleTriggerAction = (
    pluginId: string,
    action: PluginActionDescriptor,
    accountId: string | null
  ) => {
    if (action.fields && action.fields.length > 0) {
      setActionDialog({
        open: true,
        pluginId,
        accountId,
        action,
        result: null,
        busy: false,
      });
    } else {
      void executePluginAction(pluginId, action, accountId, {});
    }
  };

  const commands = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: "nav:overview", label: "Overview & Usage Limits", group: "Navigate", icon: <Home size={15} /> },
      { id: "nav:plugins", label: "Plugins", group: "Navigate", icon: <Blocks size={15} /> },
      { id: "nav:accounts", label: "Accounts & Auth", group: "Navigate", icon: <Users size={15} /> },
      { id: "nav:routing", label: "Routing, Tiers & Categories", group: "Navigate", icon: <Route size={15} /> },
      { id: "nav:sessions", label: "Sessions & Console", group: "Navigate", icon: <MessageSquare size={15} /> },
      { id: "nav:requests", label: "Requests & ACP Wire Log", group: "Navigate", icon: <Activity size={15} /> },
      { id: "act:poll", label: "Poll usage limits across all accounts", group: "Actions", icon: <RefreshCw size={15} /> },
    ];
    for (const s of sessions) {
      base.push({
        id: `sess:${s.sessionId}`,
        label: s.title || `Open session ${s.sessionId.slice(0, 16)}`,
        description: s.activeTarget ? `${s.activeTarget.accountId}/${s.activeTarget.model}` : s.cwd,
        group: "Sessions",
        icon: <MessageSquare size={15} />,
      });
    }
    return base;
  }, [sessions]);

  const handleCommand = (item: CommandItem) => {
    if (item.id.startsWith("nav:")) {
      setTab(item.id.slice(4) as TabKey);
    } else if (item.id === "act:poll") {
      void refreshAll(true, true);
    } else if (item.id.startsWith("sess:")) {
      const sid = item.id.slice(5);
      setSelectedSessionId(sid);
      setTab("sessions");
      void loadSessionDetail(sid);
    }
  };

  return (
    <Shell
      activeTab={tab}
      onSelectTab={setTab}
      connState={connState}
      connLabel={connLabel}
      omniHome={health?.omniHome ?? ""}
      counts={{
        plugins: plugins.length,
        accounts: accounts.length,
        routing: routing ? Object.keys(routing.categories).length : 0,
        sessions: sessions.length,
      }}
      commands={commands}
      onRunCommand={handleCommand}
    >
      {tab === "overview" && (
        <OverviewPage
          health={health}
          plugins={plugins}
          accounts={accounts}
          models={models}
          sessions={sessions}
          traces={traces}
          limits={limits}
          polling={pollingLimits}
          onPollLimits={() => void refreshAll(true, true)}
          onGoAccounts={() => setTab("accounts")}
        />
      )}

      {tab === "plugins" && (
        <PluginsPage
          plugins={plugins}
          onInstall={async (source) => {
            await clientRef.current?.request("_omni/plugins/install", { source });
            toast({ type: "success", title: "Plugin installed via ACP" });
            await refreshAll(false);
          }}
          onRemove={async (pluginId) => {
            await clientRef.current?.request("_omni/plugins/remove", { pluginId });
            toast({ type: "info", title: `Removed plugin ${pluginId}` });
            await refreshAll(false);
          }}
          onRunAction={handleTriggerAction}
        />
      )}

      {tab === "accounts" && (
        <AccountsPage
          plugins={plugins}
          accounts={accounts}
          onCreateAccount={async (id, pluginId, label) => {
            await clientRef.current?.request("_omni/accounts/create", { id, pluginId, label });
            toast({ type: "success", title: `Created account ${id}` });
            await refreshAll(true);
          }}
          onDeleteAccount={async (accountId) => {
            await clientRef.current?.request("_omni/accounts/delete", { accountId });
            toast({ type: "info", title: `Deleted account ${accountId}` });
            await refreshAll(true);
          }}
          onStartAuth={async (accountId, slot, methodId) => {
            try {
              const step = await clientRef.current!.request<AuthStep>("_omni/auth/start", {
                accountId,
                slot,
                methodId,
              });
              setAuthDialog({ open: true, accountId, step, busy: false });
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            }
          }}
          onLogout={async (accountId, slot) => {
            await clientRef.current?.request(
              "_omni/auth/logout",
              slot ? { accountId, slot } : { accountId }
            );
            toast({
              type: "info",
              title: slot ? `Logged out ${slot} on ${accountId}` : `Logged out ${accountId}`,
            });
            await refreshAll(true);
          }}
          onRunAction={handleTriggerAction}
        />
      )}

      {tab === "routing" && (
        <RoutingPage
          routing={routing}
          accounts={accounts}
          models={models}
          limits={limits}
          onSaveRouting={async (next) => {
            const saved = await clientRef.current!.request<RoutingConfig>("_omni/routing/update", {
              config: next,
            });
            setRouting(saved);
            toast({ type: "success", title: "Routing configuration saved" });
          }}
          onResolveRoute={async (query) => {
            return await clientRef.current!.request<RouteResolution>("_omni/routing/resolve", {
              query,
            });
          }}
          onSyncCategories={async (url) => {
            const report = await clientRef.current!.request<CategoriesSyncReport>(
              "_omni/routing/sync",
              url ? { url } : {}
            );
            await refreshAll(false);
            toast({
              type: "success",
              title: `Synced categories (${report.revision})`,
            });
            return report;
          }}
          onResetCategory={async (categoryId) => {
            const updated = await clientRef.current!.request<RoutingConfig>(
              "_omni/routing/reset_category",
              { categoryId }
            );
            setRouting(updated);
            toast({ type: "success", title: `Updated category "${categoryId}" from upstream` });
          }}
        />
      )}

      {tab === "sessions" && (
        <SessionsPage
          accounts={accounts}
          models={models}
          modelProviders={modelProviders}
          sessions={sessions}
          defaultCwd={health?.defaultCwd ?? ""}
          selectedSessionId={selectedSessionId}
          detail={sessionDetail}
          liveStream={liveStream}
          onSelectSession={(id) => {
            setSelectedSessionId(id);
            setLiveStream({ active: false, thinking: false, thoughtText: "", text: "", tools: [] });
            void loadSessionDetail(id);
          }}
          onListDirs={async (path, showHidden) => {
            const client = clientRef.current;
            if (!client) throw new Error("ACP client not connected");
            return await client.request<FsListDirsResult>("_omni/fs/list_dirs", {
              path,
              showHidden,
            });
          }}
          onCreateSession={async (opts) => {
            const params: Record<string, unknown> = {
              cwd: opts.cwd,
              mcpServers: opts.mcpServers,
              _meta: {
                omni: {
                  ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
                  ...(opts.model ? { model: opts.model } : {}),
                  ...(opts.effort ? { effort: opts.effort } : {}),
                  ...(opts.fastMode ? { fastMode: true } : {}),
                  permissionMode: opts.permissionMode,
                  deliveryMode: opts.deliveryMode,
                },
              },
            };
            if (opts.systemPrompt) {
              params.systemPrompt = {
                mode: opts.systemPromptMode,
                text: opts.systemPrompt,
              };
            }
            try {
              const res = await clientRef.current!.request<{ sessionId: string }>(
                "session/new",
                params
              );
              setSelectedSessionId(res.sessionId);
              toast({ type: "success", title: `Created session ${res.sessionId}` });
              await refreshAll(false);
              await loadSessionDetail(res.sessionId);
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
              throw e;
            }
          }}
          onApplyConfig={async (sessionId, cfg) => {
            const client = clientRef.current;
            if (!client) return;
            try {
              let effectiveSessionId = sessionId;
              if (cfg.newSessionId && cfg.newSessionId !== sessionId) {
                const renamed = await client.request<{ sessionId: string }>(
                  "_omni/sessions/rename",
                  {
                    sessionId,
                    newSessionId: cfg.newSessionId,
                  }
                );
                effectiveSessionId = renamed.sessionId;
                if (selectedSessionRef.current === sessionId) {
                  selectedSessionRef.current = effectiveSessionId;
                  setSelectedSessionId(effectiveSessionId);
                }
              }
              if (cfg.title !== undefined) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "title",
                  value: cfg.title,
                });
              }
              if (cfg.fallbackTargets !== undefined) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "fallback_targets",
                  value: cfg.fallbackTargets,
                });
              }
              if (cfg.cwd) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "cwd",
                  value: cfg.cwd,
                });
              }
              if (cfg.model) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "model",
                  value: cfg.model,
                });
              }
              if (cfg.effort !== undefined) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "effort",
                  value: cfg.effort,
                });
              }
              if (cfg.fastMode !== undefined) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "fast_mode",
                  value: cfg.fastMode ? "true" : "false",
                });
              }
              if (cfg.permissionMode) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "permission_mode",
                  value: cfg.permissionMode,
                });
              }
              if (cfg.deliveryMode) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "delivery_mode",
                  value: cfg.deliveryMode,
                });
              }
              if (cfg.systemPrompt !== undefined) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "system_prompt",
                  value: cfg.systemPrompt,
                });
              }
              if (cfg.systemPromptMode) {
                await client.request("session/set_config_option", {
                  sessionId: effectiveSessionId,
                  configId: "system_prompt_mode",
                  value: cfg.systemPromptMode,
                });
              }
              const keys = Object.keys(cfg).filter((k) => (cfg as Record<string, unknown>)[k] !== undefined);
              if (keys.length === 1 && cfg.newSessionId) {
                toast({ type: "success", title: `Renamed session ID to ${effectiveSessionId}` });
              } else if (keys.length === 1 && cfg.model) {
                toast({ type: "success", title: `Switched model to ${cfg.model}` });
              } else if (keys.length === 1 && cfg.effort !== undefined) {
                const label =
                  cfg.effort === ""
                    ? "Default"
                    : cfg.effort === "none"
                    ? "No thinking"
                    : cfg.effort;
                toast({ type: "success", title: `Thinking effort set to ${label}` });
              } else if (keys.length === 1 && cfg.fastMode !== undefined) {
                toast({
                  type: "success",
                  title: cfg.fastMode ? "Fast mode enabled" : "Fast mode disabled",
                });
              } else if (keys.length === 1 && cfg.cwd) {
                toast({ type: "success", title: `Working directory updated` });
              } else {
                toast({ type: "success", title: "Session settings saved" });
              }
              await Promise.all([loadSessionDetail(effectiveSessionId), refreshSessionsAndTraces()]);
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
              throw e;
            }
          }}
          onForkSession={async (sessionId) => {
            const client = clientRef.current;
            if (!client) return;
            try {
              const res = await client.request<{ sessionId: string }>("_omni/sessions/fork", {
                sessionId,
              });
              setSelectedSessionId(res.sessionId);
              toast({ type: "success", title: `Forked session ${res.sessionId.slice(0, 16)}` });
              await refreshSessionsAndTraces();
              await loadSessionDetail(res.sessionId);
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            }
          }}
          onArchiveSession={async (sessionId, archive) => {
            const client = clientRef.current;
            if (!client) return;
            try {
              const method = archive ? "_omni/sessions/archive" : "_omni/sessions/unarchive";
              await client.request(method, { sessionId });
              toast({
                type: "success",
                title: archive ? "Archived. A new message takes it out again." : "Taken out of the archive",
              });
              await refreshSessionsAndTraces();
              await loadSessionDetail(sessionId);
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            }
          }}
          onDeleteSession={async (sessionId) => {
            const client = clientRef.current;
            if (!client) return;
            try {
              if (selectedSessionRef.current === sessionId) {
                selectedSessionRef.current = null;
                setSelectedSessionId(null);
                setSessionDetail(null);
              }
              await client.request("_omni/sessions/delete", { sessionId });
              toast({ type: "info", title: `Deleted session ${sessionId.slice(0, 16)}` });
              await refreshSessionsAndTraces();
            } catch (e) {
              toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            }
          }}
          onSendPrompt={(sessionId, text) => {
            setLiveStream({ active: true, thinking: false, thoughtText: "", text: "", tools: [] });
            void clientRef.current
              ?.request("session/prompt", {
                sessionId,
                prompt: [{ type: "text", text }],
              })
              .then(() => refreshSessionsAndTraces())
              .catch((e) => {
                setLiveStream({ active: false, thinking: false, thoughtText: "", text: "", tools: [] });
                toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
                void refreshSessionsAndTraces();
              });
          }}
          onCancel={(sessionId) => {
            clientRef.current?.notify("session/cancel", { sessionId });
            toast({ type: "info", title: "Sent ACP session/cancel" });
          }}
        />
      )}

      {tab === "requests" && (
        <RequestsPage
          traces={traces}
          wireLog={wireLog}
          onClearWire={() => setWireLog([])}
        />
      )}

      <AuthWizardDialog
        open={authDialog.open}
        accountId={authDialog.accountId}
        step={authDialog.step}
        busy={authDialog.busy}
        onClose={() => {
          setAuthDialog({ open: false, accountId: null, step: null, busy: false });
          void refreshAll(true);
        }}
        onSubmit={async (stepId, payload) => {
          if (!authDialog.accountId) return;
          setAuthDialog((prev) => ({ ...prev, busy: true }));
          try {
            const next = await clientRef.current!.request<AuthStep>("_omni/auth/submit", {
              accountId: authDialog.accountId,
              stepId,
              payload,
            });
            setAuthDialog((prev) => ({ ...prev, step: next, busy: false }));
            if (next.kind === "done") {
              void refreshAll(true);
            }
          } catch (e) {
            toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            setAuthDialog((prev) => ({ ...prev, busy: false }));
          }
        }}
        onPoll={async (stepId) => {
          const acctId = authDialog.accountId;
          const client = clientRef.current;
          if (!acctId || !client) return;
          try {
            const next = await client.request<AuthStep>("_omni/auth/submit", {
              accountId: acctId,
              stepId,
              payload: { poll: true },
            });
            if (next.kind === "done") {
              setAuthDialog((prev) =>
                prev.open && prev.accountId === acctId
                  ? { ...prev, step: next, busy: false }
                  : prev
              );
              void refreshAll(true);
            }
          } catch (e) {
            toast({ type: "error", title: e instanceof Error ? e.message : String(e) });
            setAuthDialog({ open: false, accountId: null, step: null, busy: false });
          }
        }}
        onCancel={(stepId) => {
          const acctId = authDialog.accountId;
          const client = clientRef.current;
          if (!acctId || !client) return;
          void client
            .request("_omni/auth/submit", {
              accountId: acctId,
              stepId,
              payload: { cancel: true },
            })
            .catch(() => {});
        }}
      />

      <PluginActionDialog
        open={actionDialog.open}
        action={actionDialog.action}
        result={actionDialog.result}
        busy={actionDialog.busy}
        onClose={() =>
          setActionDialog({
            open: false,
            pluginId: null,
            accountId: null,
            action: null,
            result: null,
            busy: false,
          })
        }
        onRun={async (payload) => {
          if (!actionDialog.pluginId || !actionDialog.action) return;
          await executePluginAction(
            actionDialog.pluginId,
            actionDialog.action,
            actionDialog.accountId,
            payload
          );
        }}
      />

      <PermissionApprovalDialog
        request={permQueue[0]?.params ?? null}
        onSelect={(optionId) => {
          const [head, ...rest] = permQueue;
          setPermQueue(rest);
          head?.resolve({ outcome: { outcome: "selected", optionId } });
        }}
        onCancel={() => {
          const [head, ...rest] = permQueue;
          setPermQueue(rest);
          head?.resolve({ outcome: { outcome: "cancelled" } });
        }}
      />

      <ToastStack position="bottom-right" />
    </Shell>
  );
}

export default function App() {
  return (
    <ToastStackProvider>
      <DashboardApp />
    </ToastStackProvider>
  );
}
