import { useState } from "react";
import { KeyRound, LogOut, Plus, Trash2, Users } from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { EmptyState } from "@teamofsilicons/silicon-ui/empty-state";
import { Input } from "@teamofsilicons/silicon-ui/input";
import { Select } from "@teamofsilicons/silicon-ui/select";
import type {
  AccountView,
  InstalledPluginView,
  PluginActionDescriptor,
} from "../acp";

interface AccountsPageProps {
  plugins: InstalledPluginView[];
  accounts: AccountView[];
  onCreateAccount: (id: string, pluginId: string, label?: string) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
  onStartAuth: (accountId: string, slot: string, methodId: string) => Promise<void>;
  onLogout: (accountId: string, slot: string | null) => Promise<void>;
  onRunAction: (pluginId: string, action: PluginActionDescriptor, accountId: string) => void;
}

export function AccountsPage({
  plugins,
  accounts,
  onCreateAccount,
  onDeleteAccount,
  onStartAuth,
  onLogout,
  onRunAction,
}: AccountsPageProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [pluginId, setPluginId] = useState(plugins[0]?.manifest.id ?? "");
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [startingAuthKey, setStartingAuthKey] = useState<string | null>(null);

  const openAdd = () => {
    if (!pluginId && plugins[0]) setPluginId(plugins[0].manifest.id);
    setAddOpen(true);
  };

  const handleCreate = async () => {
    const id = slug.trim().toLowerCase();
    const pid = pluginId || plugins[0]?.manifest.id;
    if (!id || !pid) return;
    setSaving(true);
    try {
      await onCreateAccount(id, pid, label.trim() || undefined);
      setSlug("");
      setLabel("");
      setAddOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <header className="pageHeader">
        <div className="pageHeaderText">
          <h1 className="pageTitle">Accounts</h1>
          <p className="pageDesc">
            Create multiple isolated accounts per plugin (for example several Codex or Claude subscriptions alongside OpenCode with OpenRouter &amp; Ollama).
          </p>
        </div>
        <div className="pageActions">
          <Button
            variant="primary"
            size="sm"
            disabled={plugins.length === 0}
            onClick={openAdd}
          >
            <Plus size={15} strokeWidth={2} />
            Add Account
          </Button>
        </div>
      </header>

      <section className="section">
        {accounts.length === 0 ? (
          <div className="group">
            <EmptyState
              icon={<Users size={22} strokeWidth={1.8} />}
              title="No accounts yet"
              description="Each account owns an isolated credential directory so multiple subscriptions and API keys never collide."
              action={
                <Button variant="primary" size="sm" disabled={plugins.length === 0} onClick={openAdd}>
                  Add Account
                </Button>
              }
            />
          </div>
        ) : (
          <div style={{ display: "grid", gap: 16 }}>
            {accounts.map((acct) => {
              const plugin = plugins.find((p) => p.manifest.id === acct.pluginId);
              const methods = plugin?.authMethods ?? [];
              const acctActions = (plugin?.actions ?? []).filter((a) => a.scope === "account");
              const status = acct.auth?.status ?? "unauthenticated";
              const slots = acct.auth?.slots ?? [];

              return (
                <div className="accountCard" key={acct.id}>
                  <div className="accountHead">
                    <div className="rowBody">
                      <div className="rowTitle">
                        <span>{acct.label}</span>
                        <Badge
                          tone={
                            status === "authenticated"
                              ? "success"
                              : status === "expired"
                                ? "warning"
                                : "neutral"
                          }
                          size="sm"
                        >
                          {status}
                        </Badge>
                      </div>
                      <div className="rowSub">
                        {acct.id} · plugin={acct.pluginId}
                      </div>
                    </div>

                    <div className="rowControls">
                      {acctActions.map((act) => (
                        <Button
                          key={act.id}
                          variant={act.dangerous ? "danger" : "secondary"}
                          size="sm"
                          onClick={() => onRunAction(acct.pluginId, act, acct.id)}
                        >
                          {act.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="slotList">
                    {slots.length === 0 ? (
                      <div className="slotRow">
                        <span className="rowDesc">
                          {acct.authError || "No auth slots reported."}
                        </span>
                      </div>
                    ) : (
                      slots.map((slot) => (
                        <div className="slotRow" key={slot.slot}>
                          <div>
                            <span className="mono">{slot.slot}</span>
                            {slot.identity && (
                              <span className="rowSub"> · {slot.identity}</span>
                            )}
                          </div>
                          <div className="rowControls">
                            <Badge
                              tone={slot.status === "authenticated" ? "success" : "neutral"}
                              size="sm"
                            >
                              {slot.status}
                            </Badge>
                            {slot.status === "authenticated" && (
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => void onLogout(acct.id, slot.slot)}
                              >
                                Logout
                              </Button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="accountFoot">
                    <div className="rowControls">
                      {methods.map((m) => {
                        const key = `${acct.id}:${m.slot}:${m.methodId}`;
                        return (
                          <Button
                            key={`${m.slot}:${m.methodId}`}
                            variant="soft"
                            size="sm"
                            loading={startingAuthKey === key}
                            disabled={startingAuthKey !== null && startingAuthKey !== key}
                            onClick={() => {
                              setStartingAuthKey(key);
                              void onStartAuth(acct.id, m.slot, m.methodId).finally(() =>
                                setStartingAuthKey(null)
                              );
                            }}
                          >
                            <KeyRound size={14} strokeWidth={2} />
                            {m.label}
                          </Button>
                        );
                      })}
                    </div>
                    <div className="rowControls">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void onLogout(acct.id, null)}
                      >
                        <LogOut size={14} strokeWidth={2} />
                        Logout All
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void onDeleteAccount(acct.id)}
                      >
                        <Trash2 size={14} strokeWidth={2} />
                        Delete
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent
          title="Add Account"
          description="Account slugs must be lowercase alphanumeric (`a-z`, `0-9`, `-`, `_`) and never contain `/`."
        >
          <form
            className="dialogStack"
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreate();
            }}
          >
            <Input
              label="Account slug"
              placeholder="codex-work"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              required
            />
            <Select
              label="Plugin"
              value={pluginId}
              onValueChange={setPluginId}
              options={plugins.map((p) => ({
                value: p.manifest.id,
                label: `${p.manifest.name} (${p.manifest.id})`,
              }))}
            />
            <Input
              label="Display label (optional)"
              placeholder="Work Codex Account"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={saving}>
                Create Account
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
