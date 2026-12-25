import { useState } from "react";
import { Blocks, Plus, Trash2 } from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { EmptyState } from "@teamofsilicons/silicon-ui/empty-state";
import { Input } from "@teamofsilicons/silicon-ui/input";
import type { InstalledPluginView, PluginActionDescriptor } from "../acp";

interface PluginsPageProps {
  plugins: InstalledPluginView[];
  onInstall: (source: string) => Promise<void>;
  onRemove: (pluginId: string) => Promise<void>;
  onRunAction: (pluginId: string, action: PluginActionDescriptor, accountId: string | null) => void;
}

export function PluginsPage({
  plugins,
  onInstall,
  onRemove,
  onRunAction,
}: PluginsPageProps) {
  const [installOpen, setInstallOpen] = useState(false);
  const [source, setSource] = useState("");
  const [installing, setInstalling] = useState(false);

  const handleInstall = async () => {
    const trimmed = source.trim();
    if (!trimmed) return;
    setInstalling(true);
    try {
      await onInstall(trimmed);
      setSource("");
      setInstallOpen(false);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="page">
      <header className="pageHeader">
        <div className="pageHeaderText">
          <h1 className="pageTitle">Plugins</h1>
          <p className="pageDesc">
            Out-of-process ACP harness drivers installed in your Omni home. Each runs bare-bones without ambient MCP or skills interference.
          </p>
        </div>
        <div className="pageActions">
          <Button variant="primary" size="sm" onClick={() => setInstallOpen(true)}>
            <Plus size={15} strokeWidth={2} />
            Install Plugin
          </Button>
        </div>
      </header>

      <section className="section">
        {plugins.length === 0 ? (
          <div className="group">
            <EmptyState
              icon={<Blocks size={22} strokeWidth={1.8} />}
              title="No plugins installed"
              description="Omni installs with no plugins. Add one from the plugin store with `omni add <plugin>` (browse omni.teamofsilicons.com/plugins), or install a custom one from a local directory or git repository."
              action={
                <Button variant="primary" size="sm" onClick={() => setInstallOpen(true)}>
                  Install Plugin
                </Button>
              }
            />
          </div>
        ) : (
          <div className="group">
            {plugins.map((p) => {
              const caps = p.manifest.capabilities ?? {};
              const capLabels = [
                caps.multi_account && "multi-account",
                caps.multi_auth_slots && "multi-auth",
                caps.system_prompt_override && "prompt-overwrite",
                caps.native_seed && "native-seed",
                caps.custom_block_transform && "block-transform",
                caps.mid_turn_steer && "steer",
                caps.limits && "limits",
              ].filter(Boolean) as string[];

              const pluginActions = (p.actions ?? []).filter((a) => a.scope === "plugin");

              return (
                <div className="row" key={p.manifest.id}>
                  <div className="rowBody">
                    <div className="rowTitle">
                      <span>{p.manifest.name}</span>
                      <Badge tone={p.health.ready ? "success" : "danger"} size="sm">
                        {p.health.ready ? "Ready" : "Missing CLI"}
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        v{p.manifest.version}
                      </Badge>
                    </div>
                    {p.manifest.description && (
                      <div className="rowDesc">{p.manifest.description}</div>
                    )}
                    <div className="rowSub">
                      {p.manifest.id} · {p.health.harnessVersion || p.manifest.harness?.install_hint || p.path} · isolation={p.manifest.isolation}
                    </div>
                    {capLabels.length > 0 && (
                      <div className="tagRow">
                        {capLabels.map((label) => (
                          <Badge key={label} tone="info" size="sm">
                            {label}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rowControls">
                    {pluginActions.map((action) => (
                      <Button
                        key={action.id}
                        variant={action.dangerous ? "danger" : "secondary"}
                        size="sm"
                        onClick={() => onRunAction(p.manifest.id, action, null)}
                      >
                        {action.label}
                      </Button>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Uninstall ${p.manifest.name}`}
                      onClick={() => void onRemove(p.manifest.id)}
                    >
                      <Trash2 size={15} strokeWidth={2} />
                      Uninstall
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent
          title="Install Plugin"
          description="Install an out-of-process Omni plugin package from a local directory or a git URL."
        >
          <form
            className="dialogStack"
            onSubmit={(e) => {
              e.preventDefault();
              void handleInstall();
            }}
          >
            <Input
              label="Plugin source"
              placeholder="/path/to/plugin or https://github.com/org/omni-plugin-foo.git"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              required
            />
            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={() => setInstallOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={installing}>
                Install
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
