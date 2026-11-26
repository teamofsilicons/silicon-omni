import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUp,
  Briefcase,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Home,
  Search,
} from "lucide-react";
import { Alert } from "@teamofsilicons/silicon-ui/alert";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { Input } from "@teamofsilicons/silicon-ui/input";
import type { FsListDirsResult } from "../acp";

interface FolderPickerDialogProps {
  open: boolean;
  initialPath?: string;
  title?: string;
  description?: string;
  onListDirs: (path: string, showHidden: boolean) => Promise<FsListDirsResult>;
  onSelect: (path: string) => void;
  onClose: () => void;
}

function buildBreadcrumbs(absPath: string): Array<{ label: string; path: string }> {
  if (!absPath) return [];
  if (absPath === "/") return [{ label: "/", path: "/" }];
  const trimmed = absPath.replace(/\/+$/, "");
  const parts = trimmed.split("/").filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

export function FolderPickerDialog({
  open,
  initialPath,
  title = "Select Working Directory",
  description = "Browse local folders over pure ACP or jump directly to any path.",
  onListDirs,
  onSelect,
  onClose,
}: FolderPickerDialogProps) {
  const [listing, setListing] = useState<FsListDirsResult | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [filter, setFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(
    async (targetPath: string, hidden: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const res = await onListDirs(targetPath, hidden);
        setListing(res);
        setPathInput(res.path);
        setFilter("");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [onListDirs]
  );

  useEffect(() => {
    if (!open) return;
    void loadDir(initialPath || "", showHidden);
  }, [open, initialPath]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredEntries = useMemo(() => {
    const entries = listing?.entries ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [listing?.entries, filter]);

  const crumbs = useMemo(() => buildBreadcrumbs(listing?.path ?? ""), [listing?.path]);

  const toggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDir(listing?.path ?? initialPath ?? "", next);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent title={title} description={description}>
        <div className="folderPicker">
          <div className="folderToolbar">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!listing?.parent || loading}
              onClick={() => listing?.parent && void loadDir(listing.parent, showHidden)}
            >
              <ArrowUp size={13} strokeWidth={2} />
              Up
            </Button>
            {listing?.defaultCwd && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={loading}
                onClick={() => void loadDir(listing.defaultCwd!, showHidden)}
              >
                <Briefcase size={13} strokeWidth={2} />
                Workspace
              </Button>
            )}
            {listing?.home && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={loading}
                onClick={() => void loadDir(listing.home!, showHidden)}
              >
                <Home size={13} strokeWidth={2} />
                Home
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={toggleHidden}
              style={{ marginLeft: "auto" }}
            >
              {showHidden ? <EyeOff size={13} strokeWidth={2} /> : <Eye size={13} strokeWidth={2} />}
              {showHidden ? "Hide dotfiles" : "Show dotfiles"}
            </Button>
          </div>

          <form
            className="folderPathForm"
            onSubmit={(e) => {
              e.preventDefault();
              void loadDir(pathInput.trim(), showHidden);
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <Input
                label="Path"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder="/path/to/project or ~/projects"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" loading={loading}>
              Go
            </Button>
          </form>

          {crumbs.length > 0 && (
            <div className="folderBreadcrumbs" aria-label="Current path breadcrumbs">
              {crumbs.map((c, idx) => (
                <span key={c.path} className="crumbSeg">
                  {idx > 0 && <ChevronRight size={12} className="crumbSep" />}
                  <button
                    type="button"
                    className={`crumbBtn ${idx === crumbs.length - 1 ? "current" : ""}`}
                    onClick={() => void loadDir(c.path, showHidden)}
                  >
                    {c.label}
                  </button>
                </span>
              ))}
            </div>
          )}

          {error && <Alert tone="danger" title={error} />}

          <div className="folderFilterRow">
            <Search size={14} strokeWidth={2} className="folderFilterIcon" />
            <input
              type="text"
              className="folderFilterInput"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter subfolders…"
              aria-label="Filter subfolders"
            />
          </div>

          <div className="folderList" role="list">
            {loading && !listing ? (
              <div className="folderEmpty">Loading directories…</div>
            ) : filteredEntries.length === 0 ? (
              <div className="folderEmpty">
                {filter ? "No matching subfolders" : "No subdirectories here — you can select this folder."}
              </div>
            ) : (
              filteredEntries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  className="folderRow"
                  onClick={() => void loadDir(entry.path, showHidden)}
                >
                  <Folder size={15} strokeWidth={1.9} className="folderRowIcon" />
                  <span className="folderRowName">{entry.name}</span>
                  <ChevronRight size={14} strokeWidth={1.8} className="folderRowChevron" />
                </button>
              ))
            )}
          </div>

          <div className="folderFooter">
            <div className="folderSelectedPath" title={listing?.path ?? pathInput}>
              <FolderOpen size={14} strokeWidth={2} />
              <span className="mono">{listing?.path ?? pathInput}</span>
            </div>
            <div className="dialogActions" style={{ marginTop: 0 }}>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!listing?.path}
                onClick={() => {
                  if (listing?.path) {
                    onSelect(listing.path);
                    onClose();
                  }
                }}
              >
                <Check size={14} strokeWidth={2} />
                Select Folder
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
